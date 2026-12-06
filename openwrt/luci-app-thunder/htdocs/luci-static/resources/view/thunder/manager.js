'use strict';
'require view';
'require form';
'require poll';
'require validation';
'require thunder.rpc as thunder';
'require thunder.logs as logView';

const styles = `
.th-manager { --th-line: var(--border-color-medium, rgba(128,128,128,.38)); }
.th-intro h2 { margin: 0 0 .45rem; font-size: 1.2rem; font-weight: 700; }
.th-intro p { margin: .2rem 0 0; line-height: 1.6; opacity: .9; }
.th-toolbar,.th-actions,.th-heading,.th-status-line,.th-toolbar-actions,.th-service-controls,.th-boot-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
.th-toolbar,.th-heading,.th-service-controls { justify-content:space-between; }
.th-toolbar { margin-bottom:.85rem; }
.th-toolbar h3,.th-heading h4 { margin:0; }
.th-card { min-width:0; padding:1rem 1.1rem; border:1px solid var(--th-line); border-radius:.75rem; }
.th-state-text { font-weight:700; }
.th-state-text[data-tone="ok"] { color:#16a34a; }
.th-state-text[data-tone="warn"] { color:#b45309; }
.th-badge { border:1px solid var(--th-line); border-radius:1rem; padding:.14rem .55rem; font-size:.85em; }
.th-badge[data-tone="ok"] { border-color:#389171; background:rgba(56,145,113,.12); }
.th-badge[data-tone="warn"] { border-color:#ac7929; background:rgba(172,121,41,.12); }
.th-service-controls { margin-top:.8rem; gap:.75rem 1.25rem; }
.th-boot-actions { margin-left:auto; }
.th-boot-label { color:var(--text-color-secondary, inherit); }
.th-card .th-control { display:inline-flex; align-items:center; justify-content:center; gap:.35rem;
	min-height:2.5rem; padding:.45rem 1.25rem; border:1px solid transparent; border-radius:.65rem; font-weight:700; text-decoration:none; }
.th-card .th-start,.th-card .th-web { color:var(--primary-color, #0067e0); background:#dceaff;
	background:color-mix(in srgb, var(--primary-color, #006ff9) 14%, var(--background-color-high, Canvas)); }
.th-card .th-stop { color:inherit; border-color:var(--th-line); background:transparent; }
.th-card .th-restart { color:#fff; background:#006ff9; }
.th-card .th-boot-on { color:#16813d; border-color:#329654; background:transparent; }
.th-card .th-boot-off { color:#c41d1d; border-color:#ed8989; background:#fcecec;
	background:color-mix(in srgb, #ed8989 16%, var(--background-color-high, Canvas)); }
.th-card .th-boot-on[aria-pressed="true"] { color:#fff; background:#16a34a; border-color:transparent; }
.th-card .th-boot-off[aria-pressed="true"] { color:#fff; background:#c52222; border-color:transparent; }
.th-card .th-control[aria-pressed="true"]:disabled { opacity:1; }
.th-card .th-control:focus-visible { outline:2px solid var(--primary-color, #006ff9); outline-offset:2px; }
.th-password-controls { display:flex; flex-direction:column; align-items:flex-start; gap:.5rem; }
.th-manager .th-remove-password { color:#fff; border-color:#b91c1c; background:#b91c1c; font-weight:600; }
.th-manager .th-remove-password:hover:not(:disabled),
.th-manager .th-remove-password[aria-pressed="true"] { color:#fff; border-color:#991b1b; background:#991b1b; }
.th-manager .th-remove-password:focus-visible { outline:2px solid #dc2626; outline-offset:2px; }
.th-feedback { margin:.55rem 0; white-space:pre-wrap; overflow-wrap:anywhere; }
.th-feedback[data-error="true"] { font-weight:600; }
.th-env-strip { display:flex; flex-wrap:wrap; gap:.65rem 1.25rem; margin:0 0 .9rem; padding:.8rem 1.1rem; border:1px solid var(--th-line); border-radius:.75rem; }
.th-env-item { display:inline-flex; align-items:center; gap:.45rem; flex-wrap:wrap; }
.th-env-label { opacity:.8; }
.th-env-item code { padding:.1rem .45rem; border:1px solid var(--th-line); border-radius:.35rem; overflow-wrap:anywhere;
	background:var(--background-color-low, rgba(128,128,128,.06)); }
.th-manager [hidden] { display:none !important; }
`;

function splitListener(value) {
	const match = /^(?:\[([0-9a-f:.]+)\]|([0-9.]+)):([0-9]+)$/i.exec(value);
	if (!match)
		return null;

	const ip = match[1] ? validation.parseIPv6(match[1]) : validation.parseIPv4(match[2]);
	const port = Number(match[3]);
	return ip && port >= 1 && port <= 65535 ? match : null;
}

function panelURL(bind) {
	if (!splitListener(bind))
		return '';

	let url;
	try {
		url = new URL('http://' + bind + '/');
	} catch (_) {
		return '';
	}
	if (url.hostname === '0.0.0.0' || url.hostname === '[::]')
		url.hostname = location.hostname;
	if ((url.hostname.startsWith('127.') || url.hostname === '[::1]') && url.hostname !== location.hostname)
		return '';
	return url.href;
}

function action(label, callback, kind) {
	const button = E('button', { type: 'button', class: 'btn cbi-button cbi-button-' + (kind || 'action') }, label);
	button.addEventListener('click', callback);
	return button;
}

function feedback(node, text, error) {
	node.textContent = text || '';
	node.hidden = !text;
	node.dataset.error = String(!!error);
}

function environmentItem(label, node) {
	return E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, label), node ]);
}

function badge(node, label, good) {
	node.textContent = label;
	node.dataset.tone = good == null ? '' : good ? 'ok' : 'warn';
}

function settingsForm(config, readonly, logs) {
	// The server never returns the stored password. Only the JSON snapshot is rendered.
	const map = new form.JSONMap({ main: { ...config } });
	map.readonly = readonly;
	const section = map.section(form.NamedSection, 'main', 'main');
	section.tab('basic', _('Basic settings'));
	if (logs) {
		section.tab('logs', _('Logs'));
		const option = section.taboption('logs', form.DummyValue, '_logs');
		option.isChanged = () => false;
		option.parse = () => Promise.resolve();
		option.render = function(_, sectionId) {
			return E('div', { class: 'cbi-value th-logs-field', 'data-field': this.cbid(sectionId) }, [ logs.node ]);
		};
	}
	const fields = {};

	function field(key, label, description, fallback) {
		const option = section.taboption('basic', form.Value, key, label, description);
		if (fallback != null) {
			option.default = fallback;
			option.rmempty = false;
		}
		fields[key] = option;
		return option;
	}

	const bind = field('bind', _('Listen address'),
		_('Use IP:port or [IPv6]:port. The default port is 5055.'), '0.0.0.0:5055');
	bind.validate = (_, value) => !!splitListener(value) || _('Invalid listener.');

	for (const [key, label, help, fallback] of [
		[ 'download_path', _('Download directory'), _('Use an absolute path on the download volume, such as /mnt/data/downloads.'), '/opt/thunder/downloads' ],
		[ 'config_path', _('Configuration directory'), _('Use an absolute path on persistent storage.'), '/opt/thunder' ],
		[ 'mount_bind_download_path', _('Core download mount'), _('Bind mount path visible to the Thunder core.'), '/thunder' ]
	]) {
		const option = field(key, label, help, fallback);
		option.validate = (_, value) => /^\/[^\x00-\x1f\x7f=]*$/.test(value) && !value.includes('\\r') ||
			_('Use absolute directory paths.');
	}

	field('auth_user', _('Panel username'), _('Default username: admin. Leave blank for password-only login.'));
	const passwordHelp = config?.auth_password_set ?
		_('Leave blank to keep the current password.') : _('Set a password for access beyond localhost.');
	const password = field('auth_password', _('Panel password'),
		_('Default password: admin123. Change it after installation.') + ' ' + passwordHelp);
	password.password = true;
	let removePassword = false;
	const renderPassword = password.renderWidget.bind(password);
	password.renderWidget = function(sectionId, optionIndex, value) {
		const input = renderPassword(sectionId, optionIndex, value);
		const remove = E('button', {
			type: 'button',
			class: 'btn cbi-button th-remove-password',
			disabled: readonly || !config?.auth_password_set,
			'aria-pressed': String(removePassword)
		}, removePassword ? _('Cancel password removal') : _('Remove stored password'));
		remove.addEventListener('click', () => {
			removePassword = !removePassword;
			remove.setAttribute('aria-pressed', String(removePassword));
			remove.textContent = removePassword ? _('Cancel password removal') : _('Remove stored password');
		});
		return E('div', { class: 'th-password-controls' }, [ input, remove ]);
	};

	for (const [key, label] of [ [ 'uid', _('User ID (UID)') ], [ 'gid', _('Group ID (GID)') ] ])
		field(key, label, null, '0').datatype = 'and(uinteger,range(0,4294967294))';

	return {
		map,
		values() {
			const values = Object.fromEntries(Object.entries(fields).map(([key, option]) =>
				[ key, option.formvalue('main') ?? '' ]));
			if (removePassword) {
				if (values.auth_password)
					throw new Error(_('Choose either a new password or removal.'));
				values.keep_password = false;
			} else {
				values.keep_password = !values.auth_password;
			}
			return values;
		}
	};
}

return view.extend({
	load() {
		const methods = [ 'start', 'stop', 'restart', 'boot', 'install', 'save_config', 'logs' ];
		return Promise.all([
			thunder.status().catch(() => null),
			thunder.config().then(config => config.error ? null : config).catch(() => null),
			Promise.all(methods.map(async method => [ method, await thunder.allowed(method) ]))
		]);
	},

	async render([status, config, permissions]) {
		const allowed = Object.fromEntries(permissions);
		let pending = false;
		let refreshing;
		let statusError = !status;
		let settings;
		const logs = allowed.logs ? logView.create() : null;
		const notices = E('div', { role: 'status' });
		const result = E('p', { class: 'th-feedback', role: 'status', hidden: true });
		const saveResult = E('p', { class: 'th-feedback', role: 'status', hidden: true });
		const settingsNode = E('div');
		const version = E('span');
		const cli = E('span', { class: 'th-badge' });
		const core = E('span', { class: 'th-badge' });
		const bash = E('span', { class: 'th-badge' });
		const running = E('span', { class: 'th-state-text' });
		const listener = E('code');
		const web = E('a', {
			class: 'btn cbi-button cbi-button-action th-control th-web', target: '_blank', rel: 'noopener noreferrer'
		}, [ _('Open web panel'), E('span', { 'aria-hidden': 'true' }, ' ↗') ]);

		const refresh = action(_('Recheck'), () => refreshStatus());
		const start = action(_('Start'), () => submit(result, () => thunder.start()));
		const stop = action(_('Stop'), () => submit(result, () => thunder.stop()), 'reset');
		const restart = action(_('Restart'), () => submit(result, () => thunder.restart()), 'apply');
		const bootOn = action(_('Enabled'), () => submit(result, () => thunder.boot(true)));
		const bootOff = action(_('Disabled'), () => submit(result, () => thunder.boot(false)));
		for (const [control, style] of [
			[ start, 'th-start' ], [ stop, 'th-stop' ], [ restart, 'th-restart' ],
			[ bootOn, 'th-boot-on' ], [ bootOff, 'th-boot-off' ]
		])
			control.classList.add('th-control', style);
		const install = action(_('Initialize core'), () => submit(result, () => thunder.install()));
		install.title = _('Save the settings first. Initialization downloads and extracts the Synology SPK and requires internet access.');
		const save = action(_('Save'), () => submit(saveResult, () => saveSettings(false)), 'save');
		const apply = action(_('Save & Apply'), () => submit(saveResult, () => saveSettings(true)), 'apply');
		const reset = action(_('Reset'), () => {
			feedback(saveResult);
			return drawSettings();
		}, 'reset');

		async function drawSettings() {
			settings = settingsForm(config, !allowed.save_config || !config, logs);
			const formNode = await settings.map.render();
			formNode.querySelector('div[data-tab="logs"]')?.addEventListener('cbi-tab-active', () => {
				if (!logs.isPaused())
					logs.load();
			});
			settingsNode.replaceChildren(...(config ? [] : [
				E('p', { class: 'alert-message warning' }, _('Could not read Thunder settings.'))
			]), formNode);
		}

		async function saveSettings(restartService) {
			await settings.map.parse();
			const values = settings.values();
			const response = thunder.check(await thunder.save(values));
			const { auth_password, keep_password, ...publicValues } = values;
			config = { ...config, ...publicValues, auth_password_set: keep_password ? config.auth_password_set : !!auth_password };
			await drawSettings();
			if (restartService) {
				try {
					thunder.check(await thunder.restart());
				} catch (err) {
					throw new Error(_('Settings saved, but the service could not be restarted.') + ' ' + err.message);
				}
				return { ok: true };
			}
			return response;
		}

		function paint() {
			const s = status || {};
			const unknown = _('Unknown');
			const busy = pending || !!s.install_running;
			version.textContent = s.version || '—';
			badge(cli, !status ? unknown : s.installed ? _('Installed') : _('Missing'), s.installed);
			badge(bash, !status ? unknown : s.bash_ready ? _('Installed') : _('Missing'), s.bash_ready);
			badge(core, !status ? unknown : s.install_running ? _('Initializing') :
				s.core_ready ? _('Initialized') : _('Uninitialized'), status && s.core_ready && !s.install_running);
			badge(running, !status ? unknown : s.running ? _('Running') : _('Stopped'), s.running);
			listener.textContent = s.running ? s.active_bind || unknown : '—';
			logs?.updateRecent([ s.last_failure && _('Last service failure') + ': ' + s.last_failure,
				s.install_log, s.service_log ].filter(Boolean).join('\n\n'));

			const url = s.running && panelURL(s.active_bind || '');
			web.hidden = !url;
			if (url)
				web.href = url;
			else
				web.removeAttribute('href');

			const messages = [];
			if (statusError)
				messages.push(_('Could not refresh Thunder status.'));
			if (s.last_failure)
				messages.push(_('Last service failure') + ': ' + s.last_failure);
			if (status && !s.core_ready && !s.install_running)
				messages.push(_('Initialize the core before starting Thunder. Internet access is required.'));
			if (status && !s.bash_ready)
				messages.push(_('Install Bash to use the NAS assistant and speed-test plugins.'));
			notices.replaceChildren(...messages.map(message => E('p', { class: 'alert-message warning' }, message)));

			refresh.disabled = !!refreshing;
			start.disabled = busy || !allowed.start || !status || !s.installed || !s.core_ready || s.running;
			stop.disabled = busy || !allowed.stop || !status;
			restart.disabled = busy || !allowed.restart || !s.installed || !s.core_ready;
			bootOn.disabled = pending || !allowed.boot || !status || s.enabled;
			bootOff.disabled = pending || !allowed.boot || !status || !s.enabled;
			bootOn.setAttribute('aria-pressed', String(s.enabled === true));
			bootOff.setAttribute('aria-pressed', String(s.enabled === false));
			install.disabled = busy || !allowed.install || !s.installed || s.running;
			save.disabled = reset.disabled = busy || !allowed.save_config || !config;
			apply.disabled = save.disabled || !allowed.restart;
			const basic = settingsNode.querySelector('div[data-tab="basic"]');
			if (basic)
				basic.inert = busy;
		}

		function refreshStatus() {
			if (!refreshing) {
				refreshing = thunder.status().then(next => {
					status = next;
					statusError = false;
				}).catch(() => {
					statusError = true;
				}).finally(() => {
					refreshing = null;
					paint();
				});
				refresh.disabled = true;
			}
			return refreshing;
		}

		async function submit(node, operation) {
			if (pending)
				return;
			pending = true;
			feedback(node);
			paint();
			try {
				const response = thunder.check(await operation());
				feedback(node, response.message ? _(response.message) : _('Operation completed'));
			} catch (err) {
				feedback(node, err.message || _('RPC request failed'), true);
			} finally {
				if (refreshing)
					await refreshing;
				await refreshStatus();
				pending = false;
				paint();
			}
		}

		await drawSettings();
		const root = E('div', { class: 'th-manager' }, [
			E('style', {}, styles + logView.styles),
			E('section', { class: 'cbi-section th-intro' }, [
				E('h2', {}, _('Thunder')),
				E('p', {}, _('Thunder provides remote downloads using the Synology Xunlei package.')),
				E('p', {}, _('For testing only. Remove after testing.'))
			]),
			E('section', { class: 'cbi-section' }, [
				E('div', { class: 'th-toolbar' }, [
					E('h3', {}, _('Overview')),
					E('div', { class: 'th-toolbar-actions' }, [ install, refresh ])
				]),
				notices, result,
				E('div', { class: 'th-env-strip' }, [
					environmentItem(_('Version'), version),
					environmentItem(_('Active listener'), listener),
					environmentItem(_('Thunder CLI'), cli),
					environmentItem(_('Thunder core'), core),
					environmentItem(_('Bash dependency'), bash)
				]),
				E('article', { class: 'th-card' }, [
					E('div', { class: 'th-heading' }, [
						E('div', { class: 'th-status-line' }, [ E('h4', {}, 'Thunder'), running ]),
						web
					]),
					E('div', { class: 'th-service-controls' }, [
						E('div', { class: 'th-actions', role: 'group', 'aria-label': _('Service') }, [ start, stop, restart ]),
						E('div', { class: 'th-boot-actions', role: 'group', 'aria-label': _('Start at boot') }, [
							E('span', { class: 'th-boot-label' }, _('Start at boot') + '：'), bootOn, bootOff
						])
					])
				])
			]),
			settingsNode, saveResult,
			allowed.save_config ? E('div', { class: 'cbi-page-actions' }, [ apply, save, reset ]) : null
		]);
		paint();

		let mounted = false;
		poll.add(function pollStatus() {
			if (root.isConnected) {
				mounted = true;
				const tasks = [];
				if (!pending)
					tasks.push(refreshStatus());
				if (logs?.isVisible() && !logs.isPaused())
					tasks.push(logs.load());
				return Promise.all(tasks);
			} else if (mounted) {
				poll.remove(pollStatus);
			}
		}, 5);

		return root;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
