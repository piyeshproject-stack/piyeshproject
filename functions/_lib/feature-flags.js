// Runtime Feature Flag Resolver for Cloudflare Pages Functions
// Mirrors assets/js/feature-flags.js so Cloudflare Functions evaluate env.FEATURE_FLAGS directly
// and serve resolved flags to the frontend via /api/public-data (1h edge cached, 0 DB reads).

export const ALL_CODES = [
    // 0. Recently Added (New) (14)
    'tv3', 'p3d', 'arvr', 'lsrc', 'wafl', 'pver', 'rpol', 'zoom', 'gobe', 'chnk', 'ck2s', 'ibn', 'dred', 'ecch',
    // 1. Core Catalog (10)
    'prd', 'var', 'fls', 'cat', 'mbr', 'low', 'pblk', 'pimp', 'pvid', 'pcsv',
    // 2. Storefront & Design (12)
    'bnr', 'bhot', 'hsec', 'relp', 'cshr', 'tv2', 'thm', 'mnt', 'pkp', 'acc', 'pol', 'team',
    // 3. Checkout & Conversion (8)
    'cart', 'dir', 'dz', 'adn', 'ado', 'fun', 'wa', 'msg',
    // 4. Payments & Crypto (8)
    'cod', 'adv', 'mfs', 'cpm', 'ogw', 'bnm', 'cry', 'web3',
    // 5. Promos & Retention (4)
    'prm', 'ptg', 'rep', 'rev',
    // 6. AI Features (5)
    'aic', 'aiv', 'aio', 'aig', 'dair',
    // 7. Orders & Fulfillment (9)
    'ord', 'oblk', 'ocsv', 'cour', 'fpay', 'spl', 'inv', 'trk', 'frd',
    // 8. Analytics & SEO (8)
    'kpi', 'ins', 'icsv', 'crm', 'pxl', 'seo', 'ogc', 'iseo',
    // 9. Admin UX & Utilities (6)
    'cmdk', 'lang', 'dark', 'tawk', 'offl', 'ctxm',
    // 10. Notifications & Team (4)
    'tg', 't2f', 'stf', 'alog',
    // 11. Tools & Developer (10)
    'dev', 'sql', 'bkp', 'cprg', 'ccss', 'r2m', 'hprx', 'tsal', 'tid', 'wrk'
];

const CODE_SET = new Set(ALL_CODES);

const PKG_8K = ['prd', 'var', 'cat', 'bnr', 'hsec', 'relp', 'pol', 'rpol', 'cart', 'dir', 'dz', 'wa', 'cod', 'pver', 'mfs', 'prm', 'ord', 'inv', 'kpi', 'seo', 'tg', 'lang', 'chnk', 'dred', 'ecch'];
const PKG_12K = PKG_8K.concat(['fls', 'pvid', 'pcsv', 'thm', 'acc', 'team', 'adn', 'ado', 'fun', 'adv', 'cpm', 'ptg', 'rep', 'rev', 'trk', 'cour', 'ocsv', 'pxl', 'ogc', 'dark', 'cmdk', 'tawk', 'offl', 'wafl', 'zoom', 'lsrc', 'ibn']);
const PKG_16K = PKG_12K.concat(['low', 'pblk', 'pimp', 'tv2', 'tv3', 'mnt', 'pkp', 'bhot', 'msg', 'ogw', 'aic', 'aig', 'dair', 'oblk', 'fpay', 'frd', 'ins', 'crm', 'icsv', 'iseo', 'ctxm', 't2f', 'stf', 'alog', 'bkp', 'cprg', 'r2m', 'gobe', 'ck2s']);
const PKG_20K = ALL_CODES.slice();

export const PACKAGES = {
    'pkg-8k': { id: 'pkg-8k', label: 'Starter (8k)', price: '8,000 BDT', codes: PKG_8K },
    'pkg-12k': { id: 'pkg-12k', label: 'Growth (12k)', price: '12,000 BDT', codes: PKG_12K },
    'pkg-16k': { id: 'pkg-16k', label: 'Pro (16k)', price: '16,000 BDT', codes: PKG_16K },
    'pkg-20k': { id: 'pkg-20k', label: 'Flagship (20k)', price: '20,000 BDT', codes: PKG_20K }
};

function makeMap(defaultVal) {
    const m = {};
    for (let i = 0; i < ALL_CODES.length; i++) m[ALL_CODES[i]] = !!defaultVal;
    return m;
}

function splitCodeList(str) {
    return String(str || '')
        .toLowerCase()
        .split(/[\s,;+|]+/)
        .map(x => x.trim())
        .filter(Boolean);
}

export function parseFeatureExpression(rawExpr) {
    const expr = String(rawExpr || '').trim().toLowerCase();
    const includes = [];
    const excludes = [];
    const unknownCodes = [];

    if (!expr || expr === 'all') {
        return { flags: makeMap(true), baseMode: 'all', includes, excludes, unknownCodes };
    }

    let remainder = expr;
    const inMatches = expr.match(/\bin-?\(([^)]*)\)/g) || [];
    for (const grp of inMatches) {
        const inner = grp.replace(/^in-?\(|\)$/g, '');
        for (const c of splitCodeList(inner)) {
            if (CODE_SET.has(c)) {
                if (!includes.includes(c)) includes.push(c);
            } else if (!unknownCodes.includes(c)) {
                unknownCodes.push(c);
            }
        }
        remainder = remainder.replace(grp, ' ');
    }

    const exMatches = expr.match(/\bex-?\(([^)]*)\)/g) || [];
    for (const grp of exMatches) {
        const inner = grp.replace(/^ex-?\(|\)$/g, '');
        for (const c of splitCodeList(inner)) {
            if (CODE_SET.has(c)) {
                if (!excludes.includes(c)) excludes.push(c);
            } else if (!unknownCodes.includes(c)) {
                unknownCodes.push(c);
            }
        }
        remainder = remainder.replace(grp, ' ');
    }

    let baseMode = null;
    for (const tok of splitCodeList(remainder)) {
        if (tok === 'all' || PACKAGES[tok]) {
            baseMode = tok;
        } else if (CODE_SET.has(tok)) {
            if (!includes.includes(tok)) includes.push(tok);
        } else if (!unknownCodes.includes(tok)) {
            unknownCodes.push(tok);
        }
    }

    let flags;
    if (baseMode === 'all') {
        flags = makeMap(true);
    } else if (baseMode && PACKAGES[baseMode]) {
        flags = makeMap(false);
        for (const c of PACKAGES[baseMode].codes) flags[c] = true;
    } else if (inMatches.length > 0 || includes.length > 0) {
        flags = makeMap(false);
        baseMode = 'custom';
    } else {
        flags = makeMap(true);
        baseMode = 'all';
    }

    for (const c of includes) flags[c] = true;
    for (const c of excludes) flags[c] = false;

    return { flags, baseMode: baseMode || 'custom', includes, excludes, unknownCodes };
}

export function resolveEnvFeatures(env) {
    const raw = (env && (env.FEATURE_FLAGS || env.FEATURES || env.PACKAGE || env.SITE_FEATURES)) || 'all';
    return parseFeatureExpression(raw);
}

export function hasEnvFeature(env, code) {
    if (!code) return true;
    const { flags } = resolveEnvFeatures(env);
    return flags[code] !== false;
}
