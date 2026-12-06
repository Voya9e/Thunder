'use strict';
'require baseclass';
'require thunder.rpc as thunder';

const styles = `
.th-logs-field { display:block !important; padding:.35rem 0 0 !important; border-top:none !important; }
.th-log-tools { display:flex; flex-wrap:wrap; align-items:center; gap:.65rem; margin:.35rem 0 .75rem; }
.th-log-tools label { display:inline-flex; flex-wrap:wrap; align-items:center; gap:.35rem; }
.th-log-tools .cbi-input-select, .th-log-tools input[type="search"] { width:auto; max-width:100%; }
.th-log-output { box-sizing:border-box; min-height:16rem; max-height:60vh; overflow:auto;
	white-space:pre-wrap; overflow-wrap:anywhere; padding:.85rem;
	font:13px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace; color:inherit;
	border:1px solid var(--border-color-medium, rgba(128,128,128,.38)); border-radius:.65rem; }
`;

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
	let recent = '';
	let source = 'core';
	let baseline = '';
	let paused = false;
	let loading = null;
	let shown = '';

	const sourceSelect = E('select', { class: 'cbi-input-select', 'aria-label': _('Log source') }, [
		E('option', { value: 'core' }, _('Core log')),
		E('option', { value: 'service' }, _('Service log')),
		E('option', { value: 'recent' }, _('Recent output'))
	]);
	const keyword = E('input', {
		type: 'search', class: 'cbi-input-text', placeholder: _('Filter logs')
	});
	const autoscroll = E('input', { type: 'checkbox', checked: '' });
	const output = E('pre', { class: 'th-log-output', tabindex: '0', 'aria-label': _('Logs') });
	const state = E('p', { role: 'status' });
	const copied = E('span', { role: 'status' });
	const error = E('p', { class: 'alert-message warning', role: 'status', hidden: true });

	const refreshBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Refresh'));
	const pauseBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', 'aria-pressed': 'false' }, _('Pause refresh'));
	const clearBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Clear view'));
	const copyBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action' }, _('Copy'));

	function currentText() {
		return source === 'recent' ? recent : logs[source] || '';
	}

	function draw() {
		const raw = currentText();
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
		state.textContent = _('%d lines').format(lines.length);
	}

	async function load() {
		if (loading)
			return loading;
		refreshBtn.disabled = true;
		loading = thunder.logs().then(next => {
			logs = next;
			error.hidden = true;
		}).catch(() => {
			error.textContent = _('Could not refresh Thunder logs.');
			error.hidden = false;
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
		baseline = currentText();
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
		state, error,
		output
	]);

	draw();

	return {
		node,
		load,
		updateRecent(text) {
			recent = text;
			if (source === 'recent' && !paused)
				draw();
		},
		isVisible: () => node.isConnected && node.offsetParent !== null,
		isPaused: () => paused
	};
}

return baseclass.extend({ styles, create: createLogViewer });
