'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require validation';

const calls = {
	status: rpc.declare({ object: 'luci.thunder', method: 'status', expect: {} }),
	logs: rpc.declare({ object: 'luci.thunder', method: 'logs', expect: {} }),
	config: rpc.declare({ object: 'luci.thunder', method: 'config', expect: {} }),
	start: rpc.declare({ object: 'luci.thunder', method: 'start', expect: {} }),
	stop: rpc.declare({ object: 'luci.thunder', method: 'stop', expect: {} }),
	restart: rpc.declare({ object: 'luci.thunder', method: 'restart', expect: {} }),
	boot: rpc.declare({ object: 'luci.thunder', method: 'boot', params: [ 'enabled' ], expect: {} }),
	install: rpc.declare({ object: 'luci.thunder', method: 'install', expect: {} }),
	save: rpc.declare({
		object: 'luci.thunder', method: 'save_config',
		params: [ 'enabled', 'config_path', 'download_path', 'mount_bind_download_path', 'bind', 'auth_password', 'uid', 'gid', 'keep_password', 'auth_user', 'update_user' ],
		expect: {}
	})
};

const styles = `
.th-manager { --th-line: var(--border-color-medium, rgba(128,128,128,.38)); }
.th-intro h2 { margin: 0 0 .45rem; font-size: 1.2rem; font-weight: 700; }
.th-intro p { margin: .2rem 0 0; line-height: 1.6; opacity: .9; }
.th-toolbar,.th-actions,.th-heading,.th-status-line,.th-toolbar-actions { display:flex; flex-wrap:wrap; align-items:center; gap:.5rem; }
.th-toolbar,.th-heading { justify-content:space-between; }
.th-toolbar { margin-bottom:.85rem; }
.th-toolbar h3,.th-heading h4 { margin:0; }
.th-alerts { display:grid; gap:.5rem; margin-bottom:.75rem; }
.th-alerts:empty { display:none; }
.th-alert { margin:0; border-radius:.5rem; }
.th-notice { margin:.55rem 0; }
.th-notice[data-tone="error"] { color:#dc2626; font-weight:600; }
.th-save-feedback { text-align:right; }
.th-env-strip { display:flex; flex-wrap:wrap; gap:.65rem 1.25rem; margin:0 0 .9rem; padding:.75rem 1rem; border:1px solid var(--th-line); border-radius:.65rem; font-size:.92em; }
.th-env-item { display:inline-flex; align-items:center; gap:.45rem; flex-wrap:wrap; }
.th-env-label { opacity:.8; }
.th-card { min-width:0; padding:.9rem 1rem; border:1px solid var(--th-line); border-radius:.65rem; }
.th-card code { overflow-wrap:anywhere; }
.th-state-text { font-weight:700; }
.th-state-text[data-tone="ok"] { color:#16a34a; }
.th-state-text[data-tone="warn"] { color:#b45309; }
.th-badge { border:1px solid var(--th-line); border-radius:1rem; padding:.14rem .55rem; font-size:.85em; }
.th-badge[data-tone="ok"] { border-color:#389171; background:rgba(56,145,113,.12); }
.th-badge[data-tone="warn"] { border-color:#ac7929; background:rgba(172,121,41,.12); }
.th-actions { margin-top:.75rem; }
.th-boot-group { display:inline-flex; align-items:center; gap:.35rem; margin-left:auto; flex-wrap:wrap; }
.th-state-button { font-weight:600; }
.th-boot-on { color:#15803d !important; border-color:rgba(22,163,74,.45) !important; background:rgba(22,163,74,.08) !important; }
.th-boot-on.active { color:#fff !important; border-color:#16a34a !important; background:#16a34a !important; font-weight:700; }
.th-boot-off { color:#b91c1c !important; border-color:rgba(220,38,38,.45) !important; background:rgba(220,38,38,.08) !important; }
.th-boot-off.active { color:#fff !important; border-color:#dc2626 !important; background:#dc2626 !important; font-weight:700; }
.th-tabs-card .cbi-tabmenu { margin-bottom:1rem; }
.th-tab-pane[hidden] { display:none !important; }
.th-check-row { display:inline-flex; align-items:center; gap:.45rem; cursor:pointer; }
.th-log-tools { display:flex; flex-wrap:wrap; align-items:center; gap:.65rem; margin:.35rem 0 .75rem; }
.th-log-tools label { display:inline-flex; flex-wrap:wrap; align-items:center; gap:.35rem; }
.th-log-tools .cbi-input-select,.th-log-tools input[type="search"] { width:auto; max-width:100%; }
.th-log-output { box-sizing:border-box; min-height:16rem; max-height:60vh; overflow:auto;
	white-space:pre-wrap; overflow-wrap:anywhere; margin-top:.65rem; padding:.85rem;
	font:13px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;
	border:1px solid var(--th-line); border-radius:.65rem; }
.th-manager [hidden] { display:none !important; }
`;

function badge(element, label, tone) {
	element.textContent = label;
	element.dataset.tone = tone || '';
}

function webPanelURL(bind) {
	if (/^(?:\[[0-9a-f:.]+\]|[0-9.]+):[0-9]+$/i.test(bind)) {
		try {
			const url = new URL(`http://${bind}/`);
			if (url.hostname === '0.0.0.0' || url.hostname === '[::]')
				url.hostname = location.hostname;
			const loopback = url.hostname.startsWith('127.') || url.hostname === '[::1]';
			if (!loopback || url.hostname === location.hostname)
				return url.href;
		} catch (_) {
			// Invalid listener address.
		}
	}
	return '';
}

async function copyText(text) {
	if (navigator.clipboard && window.isSecureContext) {
		try {
			await navigator.clipboard.writeText(text);
			return;
		} catch (_) {
			// LuCI may be served over HTTP or lack clipboard permission.
		}
	}
	const previous = document.activeElement;
	const field = E('textarea', { readonly: '', style: 'position:fixed;left:-9999px;top:0' });
	field.value = text;
	document.body.appendChild(field);
	try {
		field.select();
		if (!document.execCommand('copy'))
			throw new Error(_('Copy manually'));
	} finally {
		field.remove();
		previous?.focus();
	}
}

function createLogViewer() {
	let logs = { core: '', service: '' };
	let source = 'core';
	let baseline = '';
	let paused = false;
	let loading = null;
	let loadedOnce = false;
	let sequence = 0;
	let shown = '';

	const sourceSelect = E('select', { class: 'cbi-input-select', 'aria-label': _('Log source') }, [
		E('option', { value: 'core' }, _('Core log')),
		E('option', { value: 'service' }, _('Service log'))
	]);
	const keyword = E('input', {
		type: 'search', class: 'cbi-input-text', placeholder: _('Filter logs')
	});
	const autoscroll = E('input', { type: 'checkbox', checked: '' });
	const output = E('pre', { class: 'th-log-output', tabindex: '0', 'aria-label': _('Logs') });
	const state = E('p', { role: 'status' });
	const copied = E('span', { role: 'status' });

	const refreshBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Refresh'));
	const pauseBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', 'aria-pressed': 'false' }, _('Pause refresh'));
	const clearBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Clear view'));
	const copyBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Copy'));

	function draw() {
		const raw = logs[source] || '';
		if (baseline && !raw.startsWith(baseline)) {
			const oldLines = baseline.split('\n');
			const freshLines = raw.split('\n');
			let overlap = Math.min(oldLines.length, freshLines.length);
			while (overlap && oldLines.slice(-overlap).join('\n') !== freshLines.slice(0, overlap).join('\n'))
				overlap--;
			baseline = freshLines.slice(0, overlap).join('\n');
		}
		const trimmed = raw.slice(baseline.length).replace(/^\n/, '');
		const needle = keyword.value.trim().toLowerCase();
		const lines = trimmed ? trimmed.split('\n').filter(line => !needle || line.toLowerCase().includes(needle)) : [];
		shown = lines.join('\n');
		const content = shown || _('No recent output');
		const previousTop = output.scrollTop;
		if (output.textContent !== content)
			output.textContent = content;
		output.scrollTop = autoscroll.checked ? output.scrollHeight : previousTop;
		refreshBtn.disabled = !!loading;
		copyBtn.disabled = !shown;
		state.textContent = (paused ? _('Pause refresh') + ' · ' : '') + lines.length + ' lines';
	}

	async function load() {
		if (loading)
			return loading;
		const id = ++sequence;
		refreshBtn.disabled = true;
		loading = calls.logs().then(next => {
			if (id === sequence && next) {
				logs = next;
				loadedOnce = true;
			}
		}).catch(() => {
			// Keep existing output on transient RPC errors.
		}).finally(() => {
			loading = null;
			draw();
		});
		return loading;
	}

	sourceSelect.addEventListener('change', () => {
		source = sourceSelect.value;
		baseline = '';
		draw();
	});
	keyword.addEventListener('input', draw);
	autoscroll.addEventListener('change', draw);
	refreshBtn.addEventListener('click', () => load());
	pauseBtn.addEventListener('click', () => {
		paused = !paused;
		pauseBtn.textContent = paused ? _('Resume refresh') : _('Pause refresh');
		pauseBtn.setAttribute('aria-pressed', String(paused));
		draw();
		if (!paused)
			load();
	});
	clearBtn.addEventListener('click', () => {
		baseline = logs[source] || '';
		draw();
	});
	copyBtn.addEventListener('click', async () => {
		try {
			await copyText(shown);
			copied.textContent = _('Copied');
		} catch (err) {
			copied.textContent = err.message || _('Copy manually');
		}
	});

	const node = E('div', {}, [
		E('div', { class: 'th-log-tools' }, [
			E('label', {}, [_('Log source'), sourceSelect]),
			E('label', {}, [_('Keyword'), keyword]),
			E('label', {}, [autoscroll, _('Auto-scroll')]),
			refreshBtn, pauseBtn, clearBtn, copyBtn, copied
		]),
		state,
		output
	]);

	draw();

	return {
		node,
		load,
		isVisible: () => node.isConnected && node.offsetParent !== null,
		isPaused: () => paused,
		isLoading: () => !!loading,
		hasLoaded: () => loadedOnce
	};
}

return view.extend({
	load() {
		return Promise.all([
			calls.status().catch(() => ({})),
			calls.config().catch(() => ({}))
		]);
	},

	render([ initialStatus, initialConfig ]) {
		let s = initialStatus || {};
		const c = initialConfig || {};
		let refreshing = null;

		function showFeedback(el, text, isError) {
			el.textContent = text || '';
			el.hidden = !text;
			el.dataset.tone = isError ? 'error' : '';
		}

		function runRpc(btn, method, argument) {
			btn.disabled = true;
			showFeedback(statusFeedback, '');
			const call = argument === undefined ? calls[method]() : calls[method](argument);
			return call.then(result => {
				const isError = !!(result.error || result.ok === false);
				const text = (result.error && _(result.error)) ||
					(result.message && _(result.message)) ||
					(result.ok === false ? _('Operation failed') : _('Operation completed'));
				showFeedback(statusFeedback, text, isError);
				return refreshStatus();
			}).catch(err => {
				showFeedback(statusFeedback, err.message || _('RPC request failed'), true);
			}).finally(() => {
				btn.disabled = false;
				paintStatus();
			});
		}

		// 第一栏：App 简介
		const introSection = E('section', { class: 'cbi-section th-intro' }, [
			E('h2', {}, 'Thunder'),
			E('p', {}, _('Thunder provides remote downloads using the Synology Xunlei package.')),
			E('p', {}, _('For testing only. Remove after testing.'))
		]);

		// 第二栏：运行状态 + 环境信息 + 服务卡片与打开 Web UI
		const initBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Initialize core'));
		initBtn.addEventListener('click', () => runRpc(initBtn, 'install'));

		const recheckBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Recheck'));
		recheckBtn.addEventListener('click', () => refreshStatus());

		const alertsBox = E('div', { class: 'th-alerts' });
		const statusFeedback = E('p', { class: 'th-notice', role: 'status', hidden: true });

		const versionEl = E('span');
		const listenerEl = E('code');
		const cliBadge = E('span', { class: 'gd-badge th-badge' });
		const coreBadge = E('span', { class: 'gd-badge th-badge' });
		const bashBadge = E('span', { class: 'gd-badge th-badge' });

		const stateText = E('span', { class: 'th-state-text' });
		const openBtn = E('a', {
			class: 'btn cbi-button cbi-button-action', target: '_blank', rel: 'noopener noreferrer'
		}, [ _('Open web panel'), E('span', { 'aria-hidden': 'true' }, ' ↗') ]);
		const openDisabledBtn = E('button', {
			type: 'button', class: 'btn cbi-button cbi-button-action', disabled: true,
			title: _('Start the service with a browser-accessible address.')
		}, _('Open web panel'));

		const startBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Start'));
		const stopBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-reset' }, _('Stop'));
		const restartBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply' }, _('Restart'));
		const bootOnBtn = E('button', { type: 'button', class: 'btn cbi-button th-state-button' }, _('Enabled'));
		const bootOffBtn = E('button', { type: 'button', class: 'btn cbi-button th-state-button' }, _('Disabled'));

		startBtn.addEventListener('click', () => runRpc(startBtn, 'start'));
		stopBtn.addEventListener('click', () => runRpc(stopBtn, 'stop'));
		restartBtn.addEventListener('click', () => runRpc(restartBtn, 'restart'));
		bootOnBtn.addEventListener('click', () => runRpc(bootOnBtn, 'boot', true));
		bootOffBtn.addEventListener('click', () => runRpc(bootOffBtn, 'boot', false));

		const statusSection = E('section', { class: 'cbi-section' }, [
			E('div', { class: 'th-toolbar' }, [
				E('h3', {}, _('Overview')),
				E('div', { class: 'th-toolbar-actions' }, [ initBtn, recheckBtn ])
			]),
			alertsBox,
			statusFeedback,
			E('div', { class: 'th-env-strip' }, [
				E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, _('Version')), versionEl ]),
				E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, _('Active listener')), listenerEl ]),
				E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, _('Thunder CLI')), cliBadge ]),
				E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, _('Thunder core')), coreBadge ]),
				E('span', { class: 'th-env-item' }, [ E('span', { class: 'th-env-label' }, _('Bash dependency')), bashBadge ])
			]),
			E('article', { class: 'th-card' }, [
				E('div', { class: 'th-heading' }, [
					E('div', { class: 'th-status-line' }, [ E('h4', {}, 'Thunder'), stateText ]),
					E('div', {}, [ openBtn, openDisabledBtn ])
				]),
				E('div', { class: 'th-actions' }, [
					startBtn, stopBtn, restartBtn,
					E('span', { class: 'th-boot-group' }, [
						E('span', { class: 'th-env-label' }, _('Start at boot') + ':'),
						bootOnBtn, bootOffBtn
					])
				])
			])
		]);

		function paintStatus() {
			versionEl.textContent = s.version || '—';
			listenerEl.textContent = s.running ? (s.active_bind || _('Unknown')) : '—';
			badge(cliBadge, s.installed ? _('Installed') : _('Missing'), s.installed ? 'ok' : 'warn');
			badge(coreBadge,
				s.install_running ? _('Initializing') : (s.core_ready ? _('Initialized') : _('Uninitialized')),
				s.core_ready ? 'ok' : 'warn');
			badge(bashBadge, s.bash_ready ? _('Installed') : _('Missing'), s.bash_ready ? 'ok' : 'warn');

			badge(stateText, s.running ? _('Running') : _('Stopped'), s.running ? 'ok' : 'warn');
			const url = s.running ? webPanelURL(s.active_bind || '') : '';
			openBtn.hidden = !url;
			openDisabledBtn.hidden = !!url;
			if (url)
				openBtn.href = url;
			else
				openBtn.removeAttribute('href');

			initBtn.disabled = !!s.install_running;
			initBtn.textContent = s.install_running ? _('Initializing') + '…' : _('Initialize core');
			recheckBtn.disabled = !!refreshing;

			bootOnBtn.className = `btn cbi-button th-state-button th-boot-on ${s.enabled ? 'active cbi-button-positive' : ''}`;
			bootOffBtn.className = `btn cbi-button th-state-button th-boot-off ${!s.enabled ? 'active cbi-button-negative' : ''}`;

			const alerts = [];
			if (s.last_failure)
				alerts.push(E('div', { class: 'alert-message warning th-alert' }, [ _('Last service failure') + ' · ' + s.last_failure ]));
			if (!s.core_ready)
				alerts.push(E('div', { class: 'alert-message warning th-alert' }, [ _('Initialize the core in Settings. Internet access is required.') ]));
			if (!s.bash_ready)
				alerts.push(E('div', { class: 'alert-message warning th-alert' }, [ _('Install Bash to use the NAS assistant and speed-test plugins.') ]));
			alertsBox.replaceChildren(...alerts);
		}

		function refreshStatus() {
			if (refreshing)
				return refreshing;
			recheckBtn.disabled = true;
			refreshing = calls.status().then(next => {
				if (next && JSON.stringify(next) !== JSON.stringify(s))
					s = next;
			}).catch(() => {
				// Keep last known status on transient poll failure.
			}).finally(() => {
				refreshing = null;
				paintStatus();
			});
			return refreshing;
		}

		// 第三栏：基本设置 & 运行日志
		const enabled = E('input', { type: 'checkbox', id: 'thunder-enabled' });
		enabled.checked = c.enabled === '1';
		const clear = E('input', { type: 'checkbox', id: 'thunder-clear-password' });

		const fields = {
			config_path: [ _('Configuration directory'), '/opt/thunder', _('Use an absolute path on persistent storage.'), 'text' ],
			download_path: [ _('Download directory'), '/opt/thunder/downloads', _('Use an absolute path on the download volume, such as /mnt/data/downloads.'), 'text' ],
			mount_bind_download_path: [ _('Core download mount'), '/thunder', _('Bind mount path visible to the Thunder core.'), 'text' ],
			bind: [ _('Listen address'), '0.0.0.0:5055', _('Use IP:port or [IPv6]:port. The default port is 5055.'), 'text' ],
			uid: [ _('User ID (UID)'), '0', _('Numeric user ID'), 'number' ],
			gid: [ _('Group ID (GID)'), '0', _('Numeric group ID'), 'number' ],
			auth_user: [ _('Panel username'), '', _('Leave blank for password-only login.'), 'text' ],
			auth_password: [ _('Panel password'), '', c.auth_password_set ? _('Leave blank to keep the current password.') : _('Set a password for access beyond localhost.'), 'password' ]
		};

		const inputs = {};
		function renderField(key) {
			const [ label, fallback, help, type ] = fields[key];
			const input = E('input', {
				class: 'cbi-input-text',
				id: `thunder-${key}`,
				type,
				value: key === 'auth_password' ? '' : (c[key] || fallback),
				min: type === 'number' ? '0' : null,
				autocomplete: type === 'password' ? 'new-password' : 'off'
			});
			inputs[key] = input;
			return E('div', { class: 'cbi-value' }, [
				E('label', { class: 'cbi-value-title', for: `thunder-${key}` }, [ label ]),
				E('div', { class: 'cbi-value-field' }, [
					input,
					E('div', { class: 'cbi-value-description' }, [ help ])
				])
			]);
		}

		const saveFeedback = E('p', { class: 'th-notice th-save-feedback', role: 'status', hidden: true });

		function saveSettings(applyRestart) {
			const values = {};
			Object.keys(fields).forEach(key => { values[key] = inputs[key].value; });
			const m = values.bind.match(/^(\[[0-9a-f:.]+\]|[0-9.]+):(\d+)$/i);
			const valid = m && (validation.parseIPv4(m[1]) || validation.parseIPv6(m[1].slice(1, -1))) && +m[2] >= 1 && +m[2] <= 65535;
			const paths = [ values.config_path, values.download_path, values.mount_bind_download_path ];
			if (!valid || paths.some(p => !/^\/[^\r\n=]*$/.test(p)) || !/^\d+$/.test(values.uid) || !/^\d+$/.test(values.gid)) {
				showFeedback(saveFeedback, _('Check the listening address, port, absolute paths and numeric IDs.'), true);
				return;
			}
			if ((clear.checked || (!c.auth_password_set && !values.auth_password)) && (values.auth_user || ![ '127.0.0.1', '[::1]' ].includes(m[1]))) {
				showFeedback(saveFeedback, _('Set a password for access beyond localhost.'), true);
				return;
			}
			showFeedback(saveFeedback, '');
			saveApplyBtn.disabled = true;
			saveBtn.disabled = true;
			resetBtn.disabled = true;
			return calls.save(
				enabled.checked ? '1' : '0',
				values.config_path,
				values.download_path,
				values.mount_bind_download_path,
				values.bind,
				clear.checked ? '' : values.auth_password,
				values.uid,
				values.gid,
				!clear.checked && !values.auth_password,
				values.auth_user,
				true
			).then(result => {
				if (result.ok) {
					c.enabled = enabled.checked ? '1' : '0';
					Object.keys(fields).forEach(key => {
						if (key !== 'auth_password')
							c[key] = values[key];
					});
					if (values.auth_password || clear.checked) {
						c.auth_password_set = !clear.checked;
						clear.checked = false;
						inputs.auth_password.value = '';
					}
					if (applyRestart) {
						return calls.restart().then(restartRes => {
							const isError = !!(restartRes.error || restartRes.ok === false);
							const text = (restartRes.error && _(restartRes.error)) ||
								(restartRes.ok === false ? _('Operation failed') : _('Operation completed'));
							showFeedback(saveFeedback, text, isError);
							return refreshStatus();
						});
					}
				}
				showFeedback(saveFeedback, (result.error && _(result.error)) || _('Saved. Restart Thunder to apply.'), !!result.error);
				return refreshStatus();
			}).catch(err => {
				showFeedback(saveFeedback, err.message || _('RPC request failed'), true);
			}).finally(() => {
				saveApplyBtn.disabled = false;
				saveBtn.disabled = false;
				resetBtn.disabled = false;
			});
		}

		function resetSettings() {
			enabled.checked = c.enabled === '1';
			clear.checked = false;
			Object.keys(fields).forEach(key => {
				inputs[key].value = key === 'auth_password' ? '' : (c[key] || fields[key][1]);
			});
			showFeedback(saveFeedback, '');
		}

		const saveApplyBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply' }, _('Save & Apply'));
		const saveBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-save' }, _('Save'));
		const resetBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-reset' }, _('Reset'));
		saveApplyBtn.addEventListener('click', () => saveSettings(true));
		saveBtn.addEventListener('click', () => saveSettings(false));
		resetBtn.addEventListener('click', resetSettings);

		const basicPane = E('div', { class: 'cbi-tabcontainer th-tab-pane', 'data-tab': 'basic' }, [
			E('div', { class: 'cbi-value' }, [
				E('label', { class: 'cbi-value-title', for: 'thunder-enabled' }, [ _('Start at boot') ]),
				E('div', { class: 'cbi-value-field' }, [
					E('label', { class: 'th-check-row' }, [ enabled, _('Enabled') ])
				])
			]),
			...['bind', 'download_path', 'uid', 'gid', 'auth_user', 'auth_password'].map(renderField),
			E('div', { class: 'cbi-value' }, [
				E('span', { class: 'cbi-value-title' }),
				E('div', { class: 'cbi-value-field' }, [
					E('label', { class: 'th-check-row' }, [ clear, _('Remove stored password') ])
				])
			]),
			renderField('config_path'),
			renderField('mount_bind_download_path')
		]);

		const logViewer = createLogViewer();
		const logsPane = E('div', { class: 'cbi-tabcontainer th-tab-pane', 'data-tab': 'logs', hidden: true }, [
			logViewer.node
		]);

		const tabBasic = E('li', { class: 'cbi-tab' }, [
			E('a', { role: 'tab', 'aria-selected': 'true', href: '#basic' }, _('Basic settings'))
		]);
		const tabLogs = E('li', { class: 'cbi-tab-disabled' }, [
			E('a', { role: 'tab', 'aria-selected': 'false', href: '#logs' }, _('Logs'))
		]);

		function switchTab(target) {
			const isBasic = target === 'basic';
			tabBasic.className = isBasic ? 'cbi-tab' : 'cbi-tab-disabled';
			tabLogs.className = isBasic ? 'cbi-tab-disabled' : 'cbi-tab';
			tabBasic.firstChild.setAttribute('aria-selected', String(isBasic));
			tabLogs.firstChild.setAttribute('aria-selected', String(!isBasic));
			basicPane.hidden = !isBasic;
			logsPane.hidden = isBasic;
			if (!isBasic && (!logViewer.isPaused() || !logViewer.hasLoaded()))
				logViewer.load();
		}

		tabBasic.addEventListener('click', e => { e.preventDefault(); switchTab('basic'); });
		tabLogs.addEventListener('click', e => { e.preventDefault(); switchTab('logs'); });

		const settingsSection = E('div', { class: 'cbi-map' }, [
			E('section', { class: 'cbi-section th-tabs-card' }, [
				E('ul', { class: 'cbi-tabmenu', role: 'tablist' }, [ tabBasic, tabLogs ]),
				basicPane,
				logsPane
			]),
			saveFeedback,
			E('div', { class: 'cbi-page-actions' }, [
				saveApplyBtn,
				saveBtn,
				resetBtn
			])
		]);

		const root = E('div', { class: 'th-manager' }, [
			E('style', {}, styles),
			introSection,
			statusSection,
			settingsSection
		]);

		paintStatus();

		let mounted = false;
		poll.add(function pollThunder() {
			if (!root.isConnected) {
				if (mounted)
					poll.remove(pollThunder);
				return;
			}
			mounted = true;
			const tasks = [ refreshStatus() ];
			if (logViewer.isVisible() && !logViewer.isPaused() && !logViewer.isLoading())
				tasks.push(logViewer.load());
			return Promise.all(tasks);
		}, 5);

		return root;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
