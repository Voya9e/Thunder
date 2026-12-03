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

function alert(message, type) {
	return E('div', { 'class': `alert-message ${type || ''} thunder-alert` }, [ message ]);
}

function button(label, method, style, argument) {
	return E('button', {
		'class': `btn ${style || ''}`,
		'click': function() {
			this.disabled = true;
			(argument === undefined ? calls[method]() : calls[method](argument)).then((result) => {
				ui.addNotification(null, E('p', [ (result.error && _(result.error)) || (result.message && _(result.message)) || (result.ok === false ? _('Operation failed') : _('Operation completed')) ]), result.error || result.ok === false ? 'error' : 'info');
				this.disabled = false;
			}).catch(function(err) {
				ui.addNotification(null, E('p', [ err.message || _('RPC request failed') ]), 'error');
				this.disabled = false;
			}.bind(this));
		}
	}, [ label ]);
}

function card(label, value, good) {
	return E('div', { 'class': 'thunder-card' }, [
		E('div', { 'class': 'thunder-card-label' }, [ label ]),
		E('div', { 'class': `thunder-card-value ${good == null ? '' : (good ? 'thunder-ok' : 'thunder-warn')}` }, [ value ])
	]);
}

function logbox(title, text) {
	return E('section', { 'class': 'thunder-panel' }, [ E('h3', [ title ]),
		text ? E('pre', { 'class': 'thunder-pre' }, [ text ]) : E('p', { 'class': 'thunder-empty' }, [ _('No recent output') ])
	]);
}

function descriptionBox(title, descriptions) {
	return E('section', { 'class': 'thunder-intro' }, [
		E('h2', [ title ]),
		...descriptions.map(text => E('p', [ text ]))
	]);
}

function webPanelButton(bind) {
	const label = _('Open web panel');
	if (/^(?:\[[0-9a-f:.]+\]|[0-9.]+):[0-9]+$/i.test(bind)) {
		try {
			const url = new URL(`http://${bind}/`);
			if (url.hostname === '0.0.0.0' || url.hostname === '[::]')
				url.hostname = location.hostname;

			// A loopback address would open the browser's own machine.
			const loopback = url.hostname.startsWith('127.') || url.hostname === '[::1]';
			if (!loopback || url.hostname === location.hostname) {
				return E('a', {
					'class': 'btn cbi-button-action',
					'href': url.href,
					'target': '_blank',
					'rel': 'noopener noreferrer'
				}, [ label, E('span', { 'aria-hidden': 'true' }, [ ' ↗' ]) ]);
			}
		} catch (err) {
			// An invalid listener has no usable Web link.
		}
	}
	return E('button', {
		'class': 'btn cbi-button-action',
		'type': 'button',
		'disabled': true,
		'title': _('Start the service with a browser-accessible address.')
	}, [ label ]);
}

function page(title, children) {
	return E('div', { 'class': 'cbi-map thunder-page' }, [
		E('style', [
			'.thunder-page{width:100%;max-width:none;margin:0;padding:0 0 2em;box-sizing:border-box}',
			'.thunder-intro,.thunder-panel,.thunder-form-group,.thunder-core-action{padding:1.25em 1.4em;margin:1em 0;border:1px solid var(--border-color-medium,#d8dee8);border-radius:10px;background:var(--background-color-high,transparent);box-shadow:0 2px 8px rgba(24,39,75,.045)}',
			'.thunder-page>.thunder-intro{margin-top:0}',
			'.thunder-intro{border-left:4px solid var(--primary-color,#356fe0)}.thunder-intro h2{margin:.1em 0 .4em;font-size:1.5em}.thunder-intro p,.thunder-muted,.thunder-field-help{color:var(--text-color-secondary,inherit)}.thunder-intro p:last-child{margin-bottom:0}',
			'.thunder-form-group h3,.thunder-panel h3,.thunder-core-action h3{margin:.1em 0 1em;font-size:1.08em}',
			'.thunder-field{display:grid;grid-template-columns:minmax(190px,250px) minmax(220px,1fr);align-items:center;gap:.5em 1.25em;padding:1em 0;border-bottom:1px solid var(--border-color-medium,#e6eaf0)}.thunder-field:last-child{border-bottom:0}',
			'.thunder-field label{font-weight:600}.thunder-field-help{grid-column:2;font-size:.9em;line-height:1.45}.thunder-field input{width:100%;max-width:44em;min-height:2.65em;box-sizing:border-box;border:1px solid var(--border-color-medium,#cbd5e1);border-radius:6px;padding:.45em .7em;background:var(--background-color-high,transparent);color:inherit;caret-color:currentColor}.thunder-field input:focus{border-color:var(--primary-color,#356fe0);outline:2px solid rgba(53,111,224,.16)}',
			'.thunder-dashboard{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin:1em 0}',
			'.thunder-quick-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16em),1fr));gap:14px;margin:1em 0}',
			'.thunder-quick-actions>.thunder-panel{margin:0}.thunder-web-panel{display:flex;align-items:center}',
			'.thunder-card{position:relative;overflow:hidden;padding:1.1em 1.2em;border:1px solid var(--border-color-medium,#d8dee8);border-radius:10px;background:var(--background-color-high,transparent);box-shadow:0 2px 8px rgba(24,39,75,.045)}',
			'.thunder-card-label{color:var(--text-color-secondary,inherit);font-size:.9em}.thunder-card-value{margin-top:.55em;font-size:1.22em;font-weight:650}',
			'.thunder-ok{color:var(--success-color,#16833d)}.thunder-warn{color:var(--warning-color,#ad6a00)}',
			'.thunder-actions{display:flex;align-items:center;flex-wrap:wrap;gap:.65em;margin:.85em 0}.thunder-actions .btn{min-height:2.55em;padding:.45em 1em;border-radius:6px;cursor:pointer}.thunder-actions .btn:disabled{opacity:.6;cursor:wait}.thunder-state-button.active{box-shadow:inset 0 0 0 2px var(--primary-color,#356fe0);font-weight:700}',
			'.thunder-pre{max-height:40em;min-height:18em;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:13px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace}',
			'.thunder-log-content{padding:1.1em;border:1px solid var(--border-color-medium,#d8dee8);border-radius:7px;background:var(--background-color-low,transparent);color:inherit}',
			'.thunder-pre::selection{color:#fff;background:var(--primary-color,#356fe0)}',
			'.thunder-empty{display:flex;min-height:16em;align-items:center;justify-content:center;border:1px dashed var(--border-color-medium,#cbd5e1);border-radius:7px;color:var(--text-color-secondary,inherit)}',
			'.thunder-alert{margin:1em 0;border-radius:7px}',
			'.thunder-core-action{border-left:4px solid var(--warning-color,#d79a20)}',
			'@media(max-width:700px){.thunder-page{padding:0 .25em 1.5em}.thunder-field{grid-template-columns:1fr;gap:.45em}.thunder-field-help{grid-column:1}.thunder-intro,.thunder-panel,.thunder-form-group,.thunder-core-action{padding:1em}}'
		].join('\n')),
		...(title ? [ E('h2', [ title ]) ] : []),
		...children
	]);
}

return view.extend({
	load: function() {
		const path = location.pathname;
		if (path.endsWith('/config'))
			return Promise.all([ calls.config() ]);
		if (path.endsWith('/log'))
			return Promise.all([ calls.logs() ]);
		return Promise.all([ calls.status() ]);
	},
	render: function(data) {
		const result = data[0] || {};
		const path = location.pathname;
		if (path.endsWith('/config'))
			return this.renderConfig(result);
		if (path.endsWith('/log'))
			return this.renderLogs(result);
		return this.renderStatus(result);
	},
	renderStatus: function(s) {
		const container = E('div', [ this.statusCards(s) ]);
		poll.add(async () => {
			const next = await calls.status();
			if (JSON.stringify(next) !== JSON.stringify(s)) {
				container.replaceChildren(this.statusCards(next));
				s = next;
			}
		}, 5);
		return container;
	},
	statusCards: function(s) {
		return page(null, [
			descriptionBox(_('Thunder'), [
				_('Thunder provides remote downloads using the Synology Xunlei package.'),
				_('For testing only. Remove after testing.')
			]),
			E('div', { 'class': 'thunder-dashboard' }, [
				card(_('Version'), s.version || '—'),
				card(_('Active listener'), s.running ? s.active_bind || _('Unknown') : '—'),
				card(_('Thunder CLI'), s.installed ? _('Installed') : _('Missing'), s.installed),
				card(_('Service status'), s.running ? _('Running') : _('Stopped'), s.running),
				card(_('Thunder core'), s.install_running ? _('Initializing') : (s.core_ready ? _('Initialized') : _('Uninitialized')), s.core_ready),
				card(_('Bash dependency'), s.bash_ready ? _('Installed') : _('Missing'), s.bash_ready)
			]),
			E('div', { 'class': 'thunder-quick-actions' }, [
				E('section', { 'class': 'thunder-panel' }, [
					E('h3', [ _('Start at boot') ]),
					E('div', { 'class': 'thunder-actions' }, [
						button(_('Enabled'), 'boot', `thunder-state-button ${s.enabled ? 'active cbi-button-positive' : ''}`, true),
						button(_('Disabled'), 'boot', `thunder-state-button ${!s.enabled ? 'active cbi-button-negative' : ''}`, false)
					])
				]),
				E('div', { 'class': 'thunder-panel thunder-web-panel' }, [
					webPanelButton(s.running && s.active_bind)
				])
			]),
			s.last_failure ? alert(_('Last service failure') + ' · ' + s.last_failure, 'warning') : '',
			logbox(_('Recent output'), [ s.install_log, s.service_log ].filter(Boolean).join('\n\n')),
			E('section', { 'class': 'thunder-panel' }, [
				E('h3', [ _('Service') ]),
				E('div', { 'class': 'thunder-actions' }, [
					button(_('Start'), 'start', 'cbi-button-action'),
					button(_('Stop'), 'stop', 'cbi-button-reset'),
					button(_('Restart'), 'restart', 'cbi-button-apply')
				])
			]),
			!s.core_ready ? alert(_('Initialize the core in Settings. Internet access is required.'), 'warning') : '',
			!s.bash_ready ? alert(_('Install Bash to use the NAS assistant and speed-test plugins.'), 'warning') : ''
		]);
	},
	renderLogs: function(logs) {
		let source = 'core', baseline = '', sequence = 0;
		const content = E('textarea', { readonly: '', rows: 16, class: 'thunder-pre thunder-log-content', style: 'width:100%;box-sizing:border-box' });
		const scroll = E('input', { type: 'checkbox', checked: '' });
		function draw() {
			const raw = logs[source] || '';
			if (baseline && !raw.startsWith(baseline)) {
				const old = baseline.split('\n'), fresh = raw.split('\n');
				let n = Math.min(old.length, fresh.length);
				while (n && old.slice(-n).join('\n') !== fresh.slice(0,n).join('\n')) n--;
				baseline = fresh.slice(0,n).join('\n');
			}
			const value = raw.slice(baseline.length).replace(/^\n/, '');
			if (content.value !== value) {
				content.value = value;
				if (scroll.checked) content.scrollTop = content.scrollHeight;
			}
		}
		async function refresh() {
			const id = ++sequence, next = await calls.logs();
			if (id === sequence) { logs = next; draw(); }
		}
		const action = (label, fn) => E('button', { class: 'btn', click: ui.createHandlerFn(this, fn) }, label);
		draw();
		poll.add(refresh, 5);
		return page(_('Logs'), [ E('section', { class: 'thunder-panel' }, [
			E('div', { class: 'thunder-actions' }, [
				E('select', { 'aria-label': _('Log source'), change: e => { source = e.target.value; baseline = ''; draw(); } }, [
					E('option', { value: 'core' }, _('Core log')), E('option', { value: 'service' }, _('Service log')) ]),
				action(_('Refresh'), refresh), action(_('Clear view'), () => { baseline = logs[source] || ''; draw(); }),
				action(_('Copy'), async () => {
					if (navigator.clipboard) await navigator.clipboard.writeText(content.value);
					else { content.select(); if (!document.execCommand('copy')) throw new Error(_('Copy manually')); }
				}), E('label', [ scroll, ' ', _('Auto-scroll') ])
			]), content
		]) ]);
	},
	renderConfig: function(c) {
		const enabled = E('input', { type: 'checkbox' });
		enabled.checked = c.enabled === '1';
		const clear = E('input', { type: 'checkbox' });
		const fields = {
			config_path: [ _('Configuration directory'), '/opt/thunder', _('Use an absolute path on persistent storage.'), 'text' ],
			download_path: [ _('Download directory'), '/opt/thunder/downloads', _('Use an absolute path on the download volume, such as /mnt/data/downloads.'), 'text' ],
			mount_bind_download_path: [ _('Core download mount'), '/thunder', _('Bind mount path visible to the Thunder core.'), 'text' ],
			bind: [ _('Listen address'), '0.0.0.0:5055', _('Use IP:port or [IPv6]:port. The default port is 5055.'), 'text' ],
			uid: [ _('User ID (UID)'), '0', _('Numeric user ID'), 'number' ],
			gid: [ _('Group ID (GID)'), '0', _('Numeric group ID'), 'number' ],
			auth_user: [ _('Panel username'), '', _('Leave blank for password-only login.'), 'text' ],
			auth_password: [ _('Panel password'), '', c.auth_password_set ? _('Leave blank to keep the current password.') : _('Set a password for access beyond localhost.'), 'password' ],
		};
		const renderField = function(key) {
			const [label, fallback, help, type] = fields[key];
			return E('div', { 'class': 'thunder-field' }, [
				E('label', { 'for': `thunder-${key}` }, [ label ]),
				E('input', {
					'class': 'cbi-input-text', 'id': `thunder-${key}`, 'type': type,
					'value': key == 'auth_password' ? '' : (c[key] || fallback),
					'min': type == 'number' ? '0' : null,
					'autocomplete': type == 'password' ? 'new-password' : 'off'
				}),
				E('div', { 'class': 'thunder-field-help' }, [ help ])
			]);
		};
		const form = E('div', {}, [
			E('section', { 'class': 'thunder-form-group' }, [
				E('h3', [ _('Basic settings') ]),
				E('label', [ enabled, ' ', _('Start at boot') ]),
				...['bind', 'download_path', 'uid', 'gid'].map(renderField)
			]),
			E('section', { 'class': 'thunder-form-group' }, [
				E('h3', [ _('Panel authentication') ]),
				renderField('auth_user'),
				renderField('auth_password'), E('label', [ clear, ' ', _('Remove stored password') ])
			]),
			E('section', { class: 'thunder-form-group' }, [
				E('h3', [ _('Advanced settings') ]), renderField('config_path'), renderField('mount_bind_download_path')
			]),
			E('div', { 'class': 'thunder-actions' }, [
				E('button', { 'class': 'btn cbi-button-save', 'click': function() {
					const values = {};
					Object.keys(fields).forEach(key => values[key] = document.getElementById(`thunder-${key}`).value);
					const m = values.bind.match(/^(\[[0-9a-f:.]+\]|[0-9.]+):(\d+)$/i);
					const valid = m && (validation.parseIPv4(m[1]) || validation.parseIPv6(m[1].slice(1,-1))) && +m[2] >= 1 && +m[2] <= 65535;
					const paths = [values.config_path, values.download_path, values.mount_bind_download_path];
					if (!valid || paths.some(p => !/^\/[^\r\n=]*$/.test(p)) || !/^\d+$/.test(values.uid) || !/^\d+$/.test(values.gid))
						return ui.addNotification(null, E('p', _('Check the listening address, port, absolute paths and numeric IDs.')), 'error');
					if ((clear.checked || (!c.auth_password_set && !values.auth_password)) && (values.auth_user || !['127.0.0.1','[::1]'].includes(m[1])))
						return ui.addNotification(null, E('p', _('Set a password for access beyond localhost.')), 'error');
					this.disabled = true;
					const saveButton = this;
					calls.save(enabled.checked ? '1' : '0', values.config_path, values.download_path,
						values.mount_bind_download_path, values.bind, clear.checked ? '' : values.auth_password, values.uid, values.gid, !clear.checked && !values.auth_password, values.auth_user, true)
						.then((result) => {
							if (result.ok && (values.auth_password || clear.checked)) { c.auth_password_set = !clear.checked; clear.checked = false; document.getElementById('thunder-auth_password').value = ''; }
							ui.addNotification(null, E('p', [ (result.error && _(result.error)) || _('Saved. Restart Thunder to apply.') ]), result.error ? 'error' : 'info');
						}).catch(function(err) {
							ui.addNotification(null, E('p', [ err.message ]), 'error');
						}).finally(() => { saveButton.disabled = false; });
				} }, [ _('Save settings') ])
			]),
			E('section', { 'class': 'thunder-core-action' }, [
				E('h3', [ _('Thunder core') ]),
				E('p', { 'class': 'thunder-muted' }, [ _('Save the settings first. Initialization downloads and extracts the Synology SPK and requires internet access.') ]),
				button(_('Initialize core'), 'install', 'cbi-button-action')
			])
		]);
		return page(null, [
			descriptionBox(_('Settings'), [ _('Restart the service after changing its settings.') ]),
			form
		]);
	},
	handleSave: null, handleSaveApply: null, handleReset: null
});
