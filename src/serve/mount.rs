//! Linux bind mount ownership for a single supervised run.
use anyhow::{bail, Context, Result};
use nix::mount::{mount, umount, MsFlags};
use std::fs::{self, File};
use std::os::unix::{fs::MetadataExt, io::AsRawFd};
use std::path::{Path, PathBuf};

struct Entry {
    id: u64,
    root: String,
    source: String,
}

fn visible_mount(path: &Path) -> Result<Option<Entry>> {
    // fdinfo 指向可见的最上层挂载，不能仅比较块设备号。
    let fd = File::open(path)?;
    let info = fs::read_to_string(format!("/proc/self/fdinfo/{}", fd.as_raw_fd()))?;
    let id: u64 = info
        .lines()
        .find_map(|s| s.strip_prefix("mnt_id:"))
        .context("missing mnt_id")?
        .trim()
        .parse()?;
    let table = fs::read_to_string("/proc/self/mountinfo")?;
    for line in table.lines() {
        let (left, right) = line.split_once(" - ").context("invalid mountinfo")?;
        let fields: Vec<_> = left.split_whitespace().collect();
        if fields.first().context("missing mount ID")?.parse::<u64>()? != id {
            continue;
        }
        let point = fields
            .get(4)
            .context("missing mount point")?
            .replace("\\040", " ")
            .replace("\\011", "\t")
            .replace("\\012", "\n")
            .replace("\\134", "\\");
        if Path::new(&point) != path {
            return Ok(None);
        }
        return Ok(Some(Entry {
            id,
            root: fields[3].into(),
            source: right
                .split_whitespace()
                .nth(1)
                .context("missing mount source")?
                .into(),
        }));
    }
    bail!("mount table changed while checking {}", path.display())
}

pub(super) struct Bind {
    target: PathBuf,
    owned_id: Option<u64>,
}

impl Bind {
    pub fn prepare(source: &Path, target: &Path) -> Result<Self> {
        let target = target.canonicalize()?;
        let source = source.canonicalize()?;
        if source == target {
            bail!("identical download and mount paths: {}", target.display());
        }
        let owned_id = if let Some(entry) = visible_mount(&target)? {
            let a = fs::metadata(&source)?;
            let b = fs::metadata(&target)?;
            if (a.dev(), a.ino()) != (b.dev(), b.ino()) {
                bail!(
                    "{} already mounted from {} (root {}), expected {}",
                    target.display(),
                    entry.source,
                    entry.root,
                    source.display()
                );
            }
            None
        } else {
            mount(
                Some(source.as_path()),
                &target,
                None::<&str>,
                MsFlags::MS_BIND,
                None::<&str>,
            )
            .with_context(|| format!("bind {} to {}", source.display(), target.display()))?;
            match visible_mount(&target) {
                Ok(Some(entry)) => Some(entry.id),
                other => {
                    // 无法确认所有权时保留现场，避免误卸其他挂载。
                    if let Err(err) = other {
                        return Err(err.context("verify new bind mount"));
                    }
                    bail!("new bind mount disappeared at {}", target.display());
                }
            }
        };
        Ok(Self { target, owned_id })
    }

    pub fn release(self) -> Result<()> {
        if let Some(id) = self.owned_id {
            if visible_mount(&self.target)?.map(|m| m.id) != Some(id) {
                bail!(
                    "mount changed at {}; refusing to unmount",
                    self.target.display()
                );
            }
            umount(&self.target).with_context(|| format!("unmount {}", self.target.display()))?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_foreign_proc_mount_without_touching_it() {
        let result = Bind::prepare(Path::new("/"), Path::new("/proc"));
        assert!(matches!(result, Err(err) if err.to_string().contains("already mounted")));
        assert!(visible_mount(Path::new("/proc")).unwrap().is_some());
    }
}
