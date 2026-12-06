'use strict';
'require baseclass';
'require rpc';

const object = 'luci.thunder';

function declare(method, params) {
	const call = rpc.declare({ object, method, params, expect: { '': {} }, reject: true });
	return (...args) => call(...args).catch(() => {
		throw new Error(_('RPC request failed'));
	});
}

const access = rpc.declare({
	object: 'session', method: 'access', params: [ 'scope', 'object', 'function' ],
	expect: { access: false }, reject: true
});

const saveConfig = declare('save_config', [
	'config_path', 'download_path', 'mount_bind_download_path', 'bind',
	'uid', 'gid', 'auth_user', 'auth_password', 'keep_password', 'update_user'
]);

return baseclass.extend({
	status: declare('status'),
	logs: declare('logs'),
	config: declare('config'),
	start: declare('start'),
	stop: declare('stop'),
	restart: declare('restart'),
	install: declare('install'),
	boot: declare('boot', [ 'enabled' ]),

	allowed(method) {
		return access('ubus', object, method).catch(() => false);
	},

	save(values) {
		return saveConfig(values.config_path, values.download_path,
			values.mount_bind_download_path, values.bind, values.uid, values.gid,
			values.auth_user, values.auth_password, values.keep_password, true);
	},

	check(result) {
		if (result.ok !== true)
			throw new Error(result.error ? _(result.error) : _('Operation failed'));
		return result;
	}
});
