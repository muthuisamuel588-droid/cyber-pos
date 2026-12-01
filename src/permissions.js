'use strict';

// Fine-grained permissions. Roles are only a starting point: an administrator
// can tick exactly what each user may do on the Users page, and the server
// checks the ticks (not the role) on every protected route.

const { forbidden } = require('./util');

const PERMISSIONS = [
  {
    key: 'canSell',
    label: 'Sell at the till',
    hint: 'Take payments and serve customers.',
    group: 'Till',
    roles: ['admin', 'manager', 'cashier'],
  },
  {
    key: 'canManageProducts',
    label: 'Products, stock & suppliers',
    hint: 'Add or edit products, categories, suppliers and stock.',
    group: 'Stock',
    roles: ['admin', 'manager'],
  },
  {
    key: 'canPurchase',
    label: 'Record purchases',
    hint: 'Receive stock from suppliers and record what was paid.',
    group: 'Stock',
    roles: ['admin', 'manager'],
  },
  {
    key: 'canManageExpenses',
    label: 'Record expenses',
    hint: 'Log money the shop spends.',
    group: 'Money',
    roles: ['admin', 'manager'],
  },
  {
    key: 'canViewReports',
    label: 'View reports & statements',
    hint: 'See sales, profit, stock and payment reports.',
    group: 'Money',
    roles: ['admin', 'manager'],
  },
  {
    key: 'canVoidSales',
    label: 'Void sales',
    hint: 'Cancel a sale and return the items to stock.',
    group: 'Money',
    roles: ['admin', 'manager'],
  },
  {
    key: 'canManageUsers',
    label: 'Users & permissions',
    hint: 'Add users and decide what each person may do.',
    group: 'System',
    roles: ['admin'],
  },
  {
    key: 'canChangeSettings',
    label: 'Shop settings',
    hint: 'Shop details, tax, currency and receipt wording.',
    group: 'System',
    roles: ['admin'],
  },
  {
    key: 'canBackup',
    label: 'Backup & restore',
    hint: 'Download, restore or erase the shop data.',
    group: 'System',
    roles: ['admin'],
  },
];

const KEYS = PERMISSIONS.map((p) => p.key);

/** What a role may do when no per-user ticks have been saved. */
function defaultPermissions(role) {
  const out = {};
  for (const permission of PERMISSIONS) {
    out[permission.key] = permission.roles.includes(role);
  }
  return out;
}

function parseStored(raw) {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

/** Effective permissions for a user row (or a bare role string). */
function resolvePermissions(user) {
  const role = typeof user === 'string' ? user : user?.role;
  const overrides = typeof user === 'string' ? {} : parseStored(user?.permissions);
  const out = defaultPermissions(role);
  for (const key of KEYS) {
    if (Object.prototype.hasOwnProperty.call(overrides, key)) out[key] = overrides[key] === true;
  }
  return out;
}

/** Coerce a request body's permission object into a full boolean map. */
function permissionMap(input) {
  const out = {};
  for (const key of KEYS) {
    out[key] = input?.[key] === true || input?.[key] === 1 || input?.[key] === '1';
  }
  return out;
}

/**
 * Only the differences from the role's defaults are stored, so a new permission
 * added in a later version still defaults correctly for existing users.
 */
function storedOverrides(role, selected) {
  const defaults = defaultPermissions(role);
  const picked = permissionMap(selected);
  const diff = {};
  let changed = false;
  for (const key of KEYS) {
    if (picked[key] !== defaults[key]) {
      diff[key] = picked[key];
      changed = true;
    }
  }
  return changed ? JSON.stringify(diff) : null;
}

/** Gate a route by one permission key, reading the live user row. */
function requirePermission(key) {
  return (req, _res, next) => {
    if (!req.user) return next(forbidden('Please sign in'));
    const row = req.db.prepare('SELECT * FROM users WHERE id = ?').get(req.userId);
    if (!row || !row.active) return next(forbidden('This account is no longer active'));
    if (!resolvePermissions(row)[key]) return next(forbidden('Your permissions do not allow that'));
    return next();
  };
}

/** Count active users (other than `excludeId`) who can manage users. */
function countUserManagers(db, excludeId = -1) {
  return db
    .prepare('SELECT * FROM users WHERE active = 1 AND id <> ?')
    .all(excludeId)
    .filter((row) => resolvePermissions(row).canManageUsers).length;
}

module.exports = {
  PERMISSIONS,
  KEYS,
  defaultPermissions,
  resolvePermissions,
  permissionMap,
  storedOverrides,
  requirePermission,
  countUserManagers,
};
