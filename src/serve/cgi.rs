//! Bounded CGI execution. The response receiver is also the cancellation handle.
use anyhow::{anyhow, bail, Context, Result};
use axum::{
    body::{Bytes, StreamBody},
    http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use futures_util::stream;
use std::{io, time::Duration};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{ChildStdout, Command},
    sync::{mpsc, oneshot, Semaphore, SemaphorePermit},
};

pub(super) static SLOTS: Semaphore = Semaphore::const_new(4);
const LIMIT: Duration = Duration::from_secs(30);
const BLOCK: usize = 8192;
const MAX_HEADERS: usize = 16 * 1024;
type Head = (StatusCode, HeaderMap);

async fn read_head(reader: &mut BufReader<ChildStdout>) -> Result<Head> {
    let mut status = StatusCode::OK;
    let mut headers = HeaderMap::new();
    let mut line = Vec::new();
    let mut remaining = MAX_HEADERS;
    loop {
        let buf = reader.fill_buf().await?;
        if buf.is_empty() {
            bail!("CGI ended before header terminator");
        }
        let len = buf
            .iter()
            .position(|&b| b == b'\n')
            .map_or(buf.len(), |n| n + 1);
        remaining = remaining
            .checked_sub(len)
            .context("CGI headers too large")?;
        line.extend_from_slice(&buf[..len]);
        reader.consume(len);
        if !line.ends_with(b"\n") {
            continue;
        }
        line.pop();
        if line.last() == Some(&b'\r') {
            line.pop();
        }
        if line.is_empty() {
            break;
        }
        if !line.starts_with(b"getEnvs ") {
            let colon = line
                .iter()
                .position(|&b| b == b':')
                .context("invalid CGI header")?;
            let name = HeaderName::from_bytes(&line[..colon])?;
            let value = line[colon + 1..].trim_ascii();
            if name == "status" {
                status = StatusCode::from_bytes(
                    value
                        .split(|b| b.is_ascii_whitespace())
                        .next()
                        .unwrap_or_default(),
                )?;
            } else {
                headers.append(name, HeaderValue::from_bytes(value)?);
            }
        }
        line.clear();
    }
    let nominated: Vec<_> = headers
        .get_all(header::CONNECTION)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .map(|s| s.trim().to_owned())
        .collect();
    for name in nominated {
        headers.remove(name);
    }
    for name in [
        "connection",
        "keep-alive",
        "transfer-encoding",
        "trailer",
        "upgrade",
        "te",
        "proxy-connection",
    ] {
        headers.remove(name);
    }
    Ok((status, headers))
}

pub(super) async fn execute(
    mut cmd: Command,
    input: Option<Bytes>,
    permit: SemaphorePermit<'static>,
) -> Result<Response> {
    let deadline = tokio::time::Instant::now() + LIMIT;
    let mut child = cmd.kill_on_drop(true).spawn().context("spawn CGI")?;
    let (headers_tx, headers_rx) = oneshot::channel();
    let (data_tx, data_rx) = mpsc::channel(1);
    let (end_tx, end_rx) = oneshot::channel();
    tokio::spawn(async move {
        let _permit = permit;
        let mut head = Some(headers_tx);
        let work = async {
            let mut stdin = child.stdin.take().context("missing CGI stdin")?;
            let mut stdout =
                BufReader::with_capacity(BLOCK, child.stdout.take().context("missing CGI stdout")?);
            let write = async move {
                if let Some(input) = input {
                    stdin.write_all(&input).await?;
                }
                drop(stdin);
                Ok::<_, anyhow::Error>(())
            };
            let read = async {
                let parsed = read_head(&mut stdout).await?;
                head.take()
                    .expect("one CGI header block")
                    .send(Ok(parsed))
                    .map_err(|_| anyhow!("client disconnected before CGI headers"))?;
                let mut buf = [0; BLOCK];
                loop {
                    let n = stdout.read(&mut buf).await?;
                    if n == 0 {
                        break;
                    }
                    data_tx
                        .send(Bytes::copy_from_slice(&buf[..n]))
                        .await
                        .map_err(|_| anyhow!("client disconnected"))?;
                }
                Ok(())
            };
            tokio::try_join!(write, read)?;
            let status = child.wait().await?;
            if !status.success() {
                bail!("CGI exited with {status}");
            }
            Ok(())
        };
        // closed() 在 CGI 尚未输出、管道阻塞、或等待子进程退出时都能唤醒。
        let (code, outcome) = tokio::select! {
            biased;
            _ = data_tx.closed() => (StatusCode::BAD_GATEWAY, Err(anyhow!("client disconnected"))),
            _ = tokio::time::sleep_until(deadline) => (StatusCode::GATEWAY_TIMEOUT, Err(anyhow!("CGI timeout"))),
            result = work => (StatusCode::BAD_GATEWAY, result),
        };
        if let Err(err) = &outcome {
            log::debug!("CGI: {err:#}");
            match child.try_wait() {
                Ok(Some(_)) => (),
                result => {
                    if let Err(e) = result {
                        log::warn!("check CGI exit: {e}");
                    }
                    if let Err(e) = child.start_kill() {
                        log::warn!("terminate CGI: {e}");
                    }
                    if let Err(e) = child.wait().await {
                        log::error!("reap CGI: {e}");
                    }
                }
            }
            if let Some(tx) = head {
                let _ = tx.send(Err(code));
            }
        }
        // 独立的结束通知不会被已满的数据队列阻塞；此时子进程已处理。
        let _ = end_tx.send(outcome.map_err(io::Error::other));
    });
    let (status, headers) = match headers_rx.await.context("CGI worker stopped")? {
        Ok(head) => head,
        Err(code) => return Ok(code.into_response()),
    };
    let chunks = stream::try_unfold((data_rx, end_rx), |(mut rx, end)| async move {
        if let Some(chunk) = rx.recv().await {
            return Ok(Some((chunk, (rx, end))));
        }
        end.await.map_err(io::Error::other)??;
        Ok::<_, io::Error>(None)
    });
    Ok((status, headers, StreamBody::new(chunks)).into_response())
}
