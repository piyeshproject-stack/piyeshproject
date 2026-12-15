import { resolveBrand, isReservedSlug, redirectDuplicateHostPath, serveNotFoundPage } from '../_lib/brand.js';
import { renderShopPage } from '../_lib/render-shop.js';

export async function onRequestGet(context) {
    const { request, env, params } = context;
    const rawSlug = params?.brand || '';

    // 301 redirect duplicate-domain paths (e.g. /ranonex.shop/shop -> /shop) before DB/slug checks
    const dupRedirect = redirectDuplicateHostPath(request, rawSlug, ['shop'], env);
    if (dupRedirect) return dupRedirect;

    if (isReservedSlug(rawSlug)) {
        return context.next();
    }

    const { brand, redirectSlug } = await resolveBrand(env, rawSlug);

    if (redirectSlug) {
        const u = new URL(request.url);
        u.pathname = `/${redirectSlug}/shop`;
        return Response.redirect(u.toString(), 301);
    }

    if (!brand) {
        return serveNotFoundPage(context);
    }

    return renderShopPage(context, brand);
}

