/**
 * Non-Destructive Admin AI Tool Registry & Executor.
 *
 * Security & Permission Policy (HARD-ENFORCED):
 *  - ZERO delete/remove/purge permissions anywhere in this registry.
 *  - GRANULAR Settings permission policy:
 *      • ALLOWED (with manual Approve card): Google & SEO (`propose_update_seo_settings`),
 *        Pickup & Stock (`propose_update_pickup_stock_settings`), and AI Brain rules (`propose_teach_ai_rule`).
 *      • STRICTLY READ-ONLY / EXPLAIN-ONLY: Telegram bots (tokens & chat IDs), Store identity,
 *        Contact & social, Messaging apps, Payments & Crypto, API keys, maintenance mode, staff, and raw SQL.
 *        AI can explain how every tab works, never edit them.
 *  - Every mutating proposal returns `{ pendingConfirmation: true }` and requires a manual
 *    Approve click in the UI confirmation card before any state change runs.
 *  - All read tools execute directly against in-memory `useStore()` state (<5ms, 0 D1/Worker calls).
 */

import { go } from "../router";
import { hasFeature } from "./features";
import { consultPageMaster } from "./pageMasterKnowledge";
import { runVisualClick, runVisualTypeField } from "./adminVisualActions";
import { buildCtx, DIMS, explore, insightMap, INSIGHTS, METRICS } from "./insights";
type LabMetric = Parameters<typeof explore>[1];
type LabDim = Parameters<typeof explore>[2];
import type { ToolDeclaration, ToolHandler } from "./adminAi";
import type { Category, Order, Product, Promo, Status, Zone } from "../types";
import type { useStore } from "../store";

type AdminStore = ReturnType<typeof useStore>;

const STAGE_RANK: Record<Status, number> = {
  Pending: 0,
  Confirmed: 1,
  Processing: 2,
  Shipped: 3,
  Delivered: 4,
  Cancelled: 5,
};

const ALLOWED_NAV_PATHS = new Set([
  "/dashboard",
  "/insights",
  "/orders",
  "/customers",
  "/products",
  "/categories",
  "/brands",
  "/banners",
  "/sections",
  "/promos",
  "/reviews",
  "/video-reviews",
  "/delivery",
  "/addons",
  "/theme",
  "/tracking",
  "/settings",
]);

const NAV_ALIASES: Record<string, string> = {
  dashboard: "/dashboard",
  home: "/dashboard",
  "ড্যাশবোর্ড": "/dashboard",
  "হোম": "/dashboard",
  insights: "/insights",
  lab: "/insights",
  analytics: "/insights",
  "রিপোর্ট": "/insights",
  "ইনসাইটস": "/insights",
  orders: "/orders",
  order: "/orders",
  "অর্ডার": "/orders",
  "অর্ডারস": "/orders",
  customers: "/customers",
  customer: "/customers",
  "কাস্টমার": "/customers",
  products: "/products",
  product: "/products",
  "প্রোডাক্ট": "/products",
  "পণ্য": "/products",
  categories: "/categories",
  category: "/categories",
  "ক্যাটাগরি": "/categories",
  brands: "/brands",
  brand: "/brands",
  "ব্র্যান্ড": "/brands",
  banners: "/banners",
  banner: "/banners",
  "ব্যানার": "/banners",
  sections: "/sections",
  section: "/sections",
  "সেকশন": "/sections",
  promos: "/promos",
  promo: "/promos",
  coupon: "/promos",
  coupons: "/promos",
  "প্রোমো": "/promos",
  "কুপন": "/promos",
  reviews: "/reviews",
  review: "/reviews",
  "রিভিউ": "/reviews",
  "video-reviews": "/video-reviews",
  videos: "/video-reviews",
  "ভিডিও": "/video-reviews",
  delivery: "/delivery",
  zones: "/delivery",
  "ডেলিভারি": "/delivery",
  addons: "/addons",
  "অ্যাডঅন": "/addons",
  theme: "/theme",
  "থিম": "/theme",
  tracking: "/tracking",
  "ট্র্যাকিং": "/tracking",
  settings: "/settings",
  "সেটিংস": "/settings",
};

function resolveNavPath(rawInput: string): string | null {
  const clean = String(rawInput || "").trim();
  if (!clean) return null;
  const qIdx = clean.indexOf("?");
  const rawBase = (qIdx >= 0 ? clean.slice(0, qIdx) : clean).trim().replace(/\/+$/, "").toLowerCase();
  const query = qIdx >= 0 ? clean.slice(qIdx) : "";
  if (ALLOWED_NAV_PATHS.has(rawBase)) return rawBase + query;
  const stripped = rawBase.replace(/^#?\/+/, "");
  if (ALLOWED_NAV_PATHS.has(`/${stripped}`)) return `/${stripped}${query}`;
  if (NAV_ALIASES[stripped]) return NAV_ALIASES[stripped] + query;
  if (NAV_ALIASES[rawBase]) return NAV_ALIASES[rawBase] + query;
  // Fuzzy substring match for Bangla/English phrases like "অর্ডার পেজে যাও" or "go to products"
  for (const [alias, target] of Object.entries(NAV_ALIASES)) {
    if (alias.length >= 3 && stripped.includes(alias)) return target + query;
  }
  return null;
}

export const ADMIN_SAFETY_PROMPT = `
[HARD SAFETY & PERMISSION BOUNDARIES]
1. You have ZERO permission to delete, remove, wipe, or purge any order, product, category, brand, banner, section, promo, review, video, staff account, or database record. Refuse any delete request politely.
2. GRANULAR \`/settings\` PERMISSIONS:
   - **ALLOWED (via manual Approve card ONLY):**
     • **Google & SEO tab:** Read with \`get_editable_settings\`, visually open with \`ui_click_action("open_settings_tab", '{"tab":"seo"}')\`, type live into \`seo_title\`, \`seo_desc\`, \`seo_keywords\`, \`seo_canonical\`, \`seo_gsc\`, and save via \`propose_update_seo_settings\`.
     • **Pickup & Stock tab:** Read with \`get_editable_settings\`, visually open with \`ui_click_action("open_settings_tab", '{"tab":"orders"}')\`, type live into \`pickup_address\`, \`pickup_map\`, \`low_stock_limit\`, and save via \`propose_update_pickup_stock_settings\`.
     • **AI Brain SOP rules:** \`propose_teach_ai_rule\`.
   - **STRICTLY READ-ONLY / EXPLAIN-ONLY (ZERO edits):**
     • **Telegram bots** (tokens, chat IDs), **Store identity**, **Contact & social**, **Messaging apps**, **Payments & Crypto / Gateways**, **API keys**, **Maintenance mode**, **Staff & Security**, and **raw SQL**. You MUST explain clearly how every tab/feature works when asked (consult \`consult_page_master("/settings", ...)\`), but politely refuse to change them automatically.
3. You DO have full permission to navigate admin pages using \`navigate_admin_page\` (supports English & Bangla names like /orders, অর্ডার, প্রোডাক্ট, ইনসাইটস, কুপন, ডেলিভারি, পিকআপ, এসইও, সেটিংস, etc.) — navigate immediately when asked!
4. You DO have permission to navigate, consult Page-Master knowledge, animate UI actions, and propose non-delete creates/edits (ALWAYS call the matching tool — NEVER claim you lack permission for these!):
   - \`consult_page_master(page, question)\`: Ask any page's local Page-Master AI for its exact buttons, fields, tabs, and workflows (0 network calls). Use it whenever unsure!
   - \`ui_click_action(action_id, payload_json)\`: Visibly highlight & click safe non-delete buttons (e.g. \`open_add_product\`, \`generate_product_sku\`, \`open_repeat_reward_modal\`, \`open_add_promo\`, \`open_settings_tab\`).
   - \`ui_fill_field_animated(field_id, value)\`: Visibly type values character-by-character into open product fields (\`name\`, \`sku\`, \`price\`, \`cost\`, \`flash_discount\`, \`ai_desc_hint\`, \`quick_category_name\`) or allowlisted Settings fields (\`seo_title\`, \`seo_desc\`, \`seo_keywords\`, \`seo_canonical\`, \`seo_gsc\`, \`pickup_address\`, \`pickup_map\`, \`low_stock_limit\`).
   - **SKU RULE:** When asked to auto-generate a SKU in the Product modal, NEVER invent or type a random SKU yourself! ALWAYS call \`ui_click_action("generate_product_sku")\` to click the real **⚡ Auto** button.
   - **CATEGORY RULE:** Always inspect existing categories with \`list_categories\` (or from \`get_store_overview\`). Match what the admin asked OR infer the best category from the product name, then call \`select_product_categories(category_names, auto_create_missing=true)\` — it selects existing categories visually OR quick-creates missing ones automatically using the shortcut input!
   - \`trigger_product_ai_description(idea_brief)\`: Send ONLY a short rough idea brief (NEVER write long HTML yourself!). The website automatically switches to Tab \`"2. Rich Description"\`, types your idea into the \`ai_desc_hint\` box, clicks \`✨ AI Write\`, and **Gemini 4 Live** generates & inserts the structured rich HTML description fast!
   - INTERACTIVE ADD PRODUCT: When asked to add a product, navigate to \`/products\`, click \`open_add_product\`, ask the admin field-by-field (Name, Price, Cost, Discount, SKU), type each answer visually via \`ui_fill_field_animated\`, discuss the product idea and call \`trigger_product_ai_description\`, and remind the admin that uploading photos is their manual step (auto-WebP compressed!).
   - \`propose_update_repeat_reward\`: You DO have full access to configure the **Repeat-Customer Reward** on \`/promos\` (NEVER create a regular promo code instead!).
   - \`propose_order_status_update\`, \`propose_order_note_update\`, \`propose_update_product\`, \`propose_create_product\`, \`propose_toggle_item_active\`, \`propose_create_category\`, \`propose_update_delivery_zone\`, \`propose_approve_review\`, \`propose_create_promo\`, \`propose_teach_ai_rule\`
5. Always use read tools to inspect real live store data before answering — never guess counts, revenue, margins, or customer history.
`.trim();

export interface PendingAiProposal {
  id: string;
  tool:
    | "propose_order_status_update"
    | "propose_order_note_update"
    | "propose_approve_review"
    | "propose_create_promo"
    | "propose_teach_ai_rule"
    | "propose_update_product"
    | "propose_create_product"
    | "propose_toggle_item_active"
    | "propose_create_category"
    | "propose_update_delivery_zone"
    | "propose_update_repeat_reward"
    | "propose_update_seo_settings"
    | "propose_update_pickup_stock_settings";
  title: string;
  summary: string;
  warning?: string;
  payload: Record<string, unknown>;
  status: "pending" | "approved" | "cancelled";
}

export const ADMIN_AI_TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: "get_store_overview",
    description: "Get instant live store summary: today/7d/30d revenue & orders, pending/stale orders, high-risk fraud orders, low-stock products, pending reviews, and counts.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "query_orders",
    description: "Search and filter orders from live store memory (read-only).",
    parameters: {
      type: "OBJECT",
      properties: {
        status: { type: "STRING", description: "Pending | Confirmed | Processing | Shipped | Delivered | Cancelled" },
        search: { type: "STRING", description: "Order ID, customer name, phone, or product name" },
        district: { type: "STRING", description: "District filter" },
        highRiskOnly: { type: "BOOLEAN", description: "Only return high/critical fraud-risk orders" },
        failedOnly: { type: "BOOLEAN", description: "Only return failed-payment orders" },
        limit: { type: "NUMBER", description: "Max rows to return (default 15, max 30)" },
      },
    },
  },
  {
    name: "get_order_details",
    description: "Inspect full details for a single order by ID including items, payment proof summary, fraud check result, and courier tracking.",
    parameters: {
      type: "OBJECT",
      properties: {
        orderId: { type: "STRING", description: "Exact order ID" },
      },
      required: ["orderId"],
    },
  },
  {
    name: "query_products",
    description: "Search and filter products including selling price, flash discount amount, cost, margin %, and stock.",
    parameters: {
      type: "OBJECT",
      properties: {
        search: { type: "STRING", description: "Product name, SKU, or tag" },
        brandId: { type: "STRING", description: "Brand ID filter" },
        lowStockOnly: { type: "BOOLEAN", description: "Only items at or below lowStockLimit" },
        flashOnly: { type: "BOOLEAN", description: "Only products with active flash discount" },
        activeOnly: { type: "BOOLEAN", description: "Filter active products only" },
        limit: { type: "NUMBER", description: "Max rows (default 15, max 30)" },
      },
    },
  },
  {
    name: "query_customers",
    description: "List and filter customers aggregated by phone number with LTV, order count, and segment.",
    parameters: {
      type: "OBJECT",
      properties: {
        segment: { type: "STRING", description: "VIP | Loyal | New | At risk | Regular" },
        search: { type: "STRING", description: "Name, phone, or district" },
        limit: { type: "NUMBER", description: "Max rows (default 15, max 30)" },
      },
    },
  },
  {
    name: "run_custom_lab_query",
    description: "Run an analytics query directly on the Insights Research Lab engine (0 D1 calls).",
    parameters: {
      type: "OBJECT",
      properties: {
        metric: {
          type: "STRING",
          description: "revenue | orders | units | aov | profit | customers | discount | delivery | cancel | advance",
        },
        dimension: {
          type: "STRING",
          description: "day | week | month | weekday | hour | category | product | color | size | brand | division | district | upazila | method | payStatus | status | source | device | promo | type | buyer | addon | cancelReason",
        },
        days: { type: "NUMBER", description: "Lookback window: 7, 30, 90, or 180 (default 30)" },
        brandId: { type: "STRING", description: "Brand ID or 'all' (default 'all')" },
        mode: { type: "STRING", description: "'valid' (exclude cancelled) or 'all'" },
        topN: { type: "NUMBER", description: "Max rows/bars to return (default 10, max 25)" },
      },
      required: ["metric", "dimension"],
    },
  },
  {
    name: "run_prebuilt_insight",
    description: "Search and execute any of the 90+ prebuilt Insights metrics by ID or keyword.",
    parameters: {
      type: "OBJECT",
      properties: {
        insightId: { type: "STRING", description: "Exact insight ID (e.g. rev_total, cancel_rate, aov)" },
        query: { type: "STRING", description: "Keyword to search insights if ID is unknown" },
        days: { type: "NUMBER", description: "Lookback window: 7, 30, 90, or 180 (default 30)" },
        brandId: { type: "STRING", description: "Brand ID or 'all'" },
      },
    },
  },
  {
    name: "query_marketing_and_reviews",
    description: "Read active promo codes, banners, homepage sections, video reviews, and customer reviews (read-only).",
    parameters: {
      type: "OBJECT",
      properties: {
        pendingReviewsOnly: { type: "BOOLEAN", description: "Only return pending reviews awaiting approval" },
      },
    },
  },
  {
    name: "navigate_admin_page",
    description: "Navigate the admin panel to an allowed page path (e.g. /orders, /products, /insights, /customers).",
    parameters: {
      type: "OBJECT",
      properties: {
        path: { type: "STRING", description: "Route path such as /orders or /orders?status=Pending" },
      },
      required: ["path"],
    },
  },
  {
    name: "propose_order_status_update",
    description: "Propose moving an order forward in status (requires manual admin confirmation; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        orderId: { type: "STRING", description: "Order ID" },
        nextStatus: { type: "STRING", description: "Confirmed | Processing | Shipped | Delivered | Cancelled" },
        reason: { type: "STRING", description: "Optional short reason or cancel reason" },
      },
      required: ["orderId", "nextStatus"],
    },
  },
  {
    name: "propose_order_note_update",
    description: "Propose updating courier tracking details or internal note on an order (requires manual admin confirmation).",
    parameters: {
      type: "OBJECT",
      properties: {
        orderId: { type: "STRING", description: "Order ID" },
        courierName: { type: "STRING" },
        trackingNumber: { type: "STRING" },
        trackingUrl: { type: "STRING" },
        note: { type: "STRING" },
      },
      required: ["orderId"],
    },
  },
  {
    name: "propose_approve_review",
    description: "Propose approving a pending customer review (requires manual admin confirmation; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        reviewId: { type: "STRING", description: "Review ID" },
      },
      required: ["reviewId"],
    },
  },
  {
    name: "propose_create_promo",
    description: "Propose creating a new promo coupon code (requires manual admin confirmation; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        code: { type: "STRING", description: "Uppercase coupon code (e.g. SAVE100)" },
        discountType: { type: "STRING", description: "Flat | Percent" },
        discountValue: { type: "NUMBER", description: "Discount amount or percentage" },
        minSpend: { type: "NUMBER", description: "Minimum cart spend (default 0)" },
        isPublic: { type: "BOOLEAN", description: "Show publicly on storefront ticker?" },
      },
      required: ["code", "discountType", "discountValue"],
    },
  },
  {
    name: "propose_teach_ai_rule",
    description: "Propose adding a new learned SOP rule to AI Brain memory (requires manual admin confirmation; does NOT change store/payment/security settings).",
    parameters: {
      type: "OBJECT",
      properties: {
        rule: { type: "STRING", description: "Clear rule to remember for future admin AI tasks" },
      },
      required: ["rule"],
    },
  },
  {
    name: "propose_update_product",
    description: "Propose editing an existing product (name, price, flash discount, cost, active, featured, desc, tags, seoKeywords). Requires manual admin approval; never deletes.",
    parameters: {
      type: "OBJECT",
      properties: {
        productId: { type: "STRING", description: "Exact product ID (optional if search matches uniquely)" },
        search: { type: "STRING", description: "Product name or SKU to locate if productId is unknown" },
        name: { type: "STRING" },
        price: { type: "NUMBER" },
        flash: { type: "NUMBER", description: "Flash discount amount in BDT" },
        cost: { type: "NUMBER" },
        active: { type: "BOOLEAN" },
        featured: { type: "BOOLEAN" },
        desc: { type: "STRING" },
        tags: { type: "STRING" },
        seoKeywords: { type: "STRING" },
      },
    },
  },
  {
    name: "propose_create_product",
    description: "Propose creating a new product (requires manual admin approval; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        price: { type: "NUMBER" },
        flash: { type: "NUMBER" },
        cost: { type: "NUMBER" },
        categoryId: { type: "STRING" },
        brandId: { type: "STRING" },
        desc: { type: "STRING" },
        tags: { type: "STRING" },
        active: { type: "BOOLEAN" },
      },
      required: ["name", "price"],
    },
  },
  {
    name: "propose_toggle_item_active",
    description: "Propose activating or deactivating a product, promo, banner, section, or video review (never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        kind: { type: "STRING", description: "product | promo | banner | section | video" },
        itemId: { type: "STRING", description: "Target item ID (or promo code for promo)" },
        active: { type: "BOOLEAN" },
      },
      required: ["kind", "itemId", "active"],
    },
  },
  {
    name: "propose_create_category",
    description: "Propose creating a new category (requires manual admin approval; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING" },
        active: { type: "BOOLEAN" },
      },
      required: ["name"],
    },
  },
  {
    name: "propose_update_delivery_zone",
    description: "Propose updating a delivery zone's charge or name (requires manual admin approval; never deletes).",
    parameters: {
      type: "OBJECT",
      properties: {
        zoneId: { type: "STRING" },
        name: { type: "STRING", description: "Zone name to match (if zoneId omitted) or new name" },
        charge: { type: "NUMBER", description: "New delivery charge in BDT" },
      },
    },
  },
  {
    name: "consult_page_master",
    description: "Consult any admin page's local Page-Master AI blueprint (exact buttons, fields, tabs, workflows, safety rules; 0 network calls). Use whenever unsure how a page or feature like Repeat-Customer Reward works.",
    parameters: {
      type: "OBJECT",
      properties: {
        page: { type: "STRING", description: "Page path or name, e.g. /promos, /products, /orders, repeat reward" },
        question: { type: "STRING", description: "What you need to know about this page" },
      },
      required: ["page"],
    },
  },
  {
    name: "ui_click_action",
    description: "Visibly highlight and click a safe non-delete UI button on the current page (e.g. open_add_product, generate_product_sku, open_repeat_reward_modal, open_add_promo, open_settings_tab with payload_json '{\"tab\":\"seo\"}' or '{\"tab\":\"orders\"}').",
    parameters: {
      type: "OBJECT",
      properties: {
        action_id: { type: "STRING", description: "Safe action ID from Page-Master blueprint" },
        payload_json: { type: "STRING", description: "Optional JSON object string" },
      },
      required: ["action_id"],
    },
  },
  {
    name: "list_categories",
    description: "List all store categories (id, name, brandId, active) from live memory so you can select exact matching categories or decide if a new one should be quick-created.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "select_product_categories",
    description: "Select one or more categories inside the open Product Add/Edit modal. Matches existing categories automatically, and if auto_create_missing is true (default), visibly quick-creates any missing category via the shortcut input!",
    parameters: {
      type: "OBJECT",
      properties: {
        category_names: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Category names to select (e.g. ['Panjabi', 'Eid Collection'])",
        },
        auto_create_missing: { type: "BOOLEAN", description: "Auto quick-create any category not yet present (default true)" },
        replace: { type: "BOOLEAN", description: "If true, replace existing selected categories instead of adding (default false)" },
      },
      required: ["category_names"],
    },
  },
  {
    name: "ui_fill_field_animated",
    description: "Visibly type a value with live typing animation into an open product modal field (name, sku, price, cost, flash_discount, ai_desc_hint, quick_category_name) or allowlisted Settings fields (seo_title, seo_desc, seo_keywords, seo_canonical, seo_gsc, pickup_address, pickup_map, low_stock_limit). Never invent a random SKU — call ui_click_action('generate_product_sku') instead.",
    parameters: {
      type: "OBJECT",
      properties: {
        field_id: { type: "STRING", description: "name | sku | price | cost | flash_discount | ai_desc_hint | quick_category_name | seo_title | seo_desc | seo_keywords | seo_canonical | seo_gsc | pickup_address | pickup_map | low_stock_limit" },
        value: { type: "STRING" },
      },
      required: ["field_id", "value"],
    },
  },
  {
    name: "trigger_product_ai_description",
    description: "Send a SHORT rough product idea brief to the Product Editor. NEVER write HTML yourself — the website automatically switches to Tab '2. Rich Description', types idea_brief into ai_desc_hint, clicks ✨ AI Write, and runs Gemini 4 Live to format and insert the final HTML description.",
    parameters: {
      type: "OBJECT",
      properties: {
        idea_brief: { type: "STRING", description: "Concise rough product idea/highlights discussed with the admin (plain text, no HTML)" },
      },
    },
  },
  {
    name: "get_editable_settings",
    description: "Read current non-secret AI-editable settings: Google & SEO (seoTitle, seoDesc, seoKeywords, canonical, gsc) and Pickup & Stock (pickup, pickupAddress, pickupMap, lowStockLimit). Never returns Telegram tokens, API keys, or payment secrets.",
    parameters: { type: "OBJECT", properties: {} },
  },
  {
    name: "propose_update_seo_settings",
    description: "Propose updating Google & SEO settings (seoTitle, seoDesc, seoKeywords, canonical, gsc). Requires manual admin approval card; never touches Telegram/payments/other settings.",
    parameters: {
      type: "OBJECT",
      properties: {
        seoTitle: { type: "STRING" },
        seoDesc: { type: "STRING" },
        seoKeywords: { type: "STRING", description: "Comma-separated keywords" },
        canonical: { type: "STRING", description: "Canonical site URL" },
        gsc: { type: "STRING", description: "Google Search Console verification code" },
      },
    },
  },
  {
    name: "propose_update_pickup_stock_settings",
    description: "Propose updating Store Pickup & Stock Alert settings (pickup, pickupAddress, pickupMap, lowStockLimit). Requires manual admin approval card; never touches Telegram/payments/other settings.",
    parameters: {
      type: "OBJECT",
      properties: {
        pickup: { type: "BOOLEAN", description: "Enable pickup from store" },
        pickupAddress: { type: "STRING" },
        pickupMap: { type: "STRING", description: "Google Maps link" },
        lowStockLimit: { type: "NUMBER", description: "Low-stock alert threshold (>= 0)" },
      },
    },
  },
  {
    name: "propose_update_repeat_reward",
    description: "Propose configuring the Repeat-Customer Reward on /promos (auto promo issued on Delivered orders). Requires manual admin approval.",
    parameters: {
      type: "OBJECT",
      properties: {
        repeatEnabled: { type: "BOOLEAN" },
        repeatType: { type: "STRING", description: "Flat | Percent" },
        repeatValue: { type: "NUMBER", description: "Discount amount or percentage" },
        repeatCap: { type: "NUMBER", description: "Max discount cap (BDT) for Percent type" },
        repeatDays: { type: "NUMBER", description: "Validity days (e.g. 30)" },
        repeatMin: { type: "NUMBER", description: "Minimum spend (BDT)" },
        repeatFreeShip: { type: "BOOLEAN" },
      },
    },
  },
];

function buildInsightsContext(store: AdminStore, days = 30, brandId = "all") {
  const safeDays = [7, 30, 90, 180].includes(days) ? days : 30;
  return buildCtx(
    {
      products: store.products.items,
      prodMap: new Map(store.products.items.map((p) => [p.id, p])),
      reviews: store.reviews.items,
      promos: store.promos.items,
      banners: store.banners.items,
      addons: store.addons.items,
      zones: store.zones.items,
      customers: store.customers,
      lowLimit: store.settings.lowStockLimit,
      catName: store.catName,
      brandName: store.brandName,
    },
    store.orders.items,
    safeDays,
    brandId || "all"
  );
}

function productTotalStock(p: { variants?: Array<{ sizes?: Record<string, number> }> }): number {
  let sum = 0;
  for (const v of p.variants || []) {
    for (const qty of Object.values(v.sizes || {})) sum += Number(qty || 0);
  }
  return sum;
}

function compactOrder(o: Order) {
  return {
    id: o.id,
    date: o.date.slice(0, 16),
    customer: o.customerName,
    phone: o.customerPhone,
    district: o.district,
    grand: o.grand,
    advance: o.advance,
    method: o.method,
    payStatus: o.payStatus,
    status: o.status,
    failed: Boolean(o.failed),
    fraudRiskLevel: o.fraudRiskLevel || o.fraudCheck?.primaryCondition?.riskLevel || "unchecked",
    fraudCondition: o.fraudCheck?.primaryCondition?.labelBn || "",
    courier: o.courierName || "",
    tracking: o.trackingNumber || "",
    itemsCount: o.items.length,
    firstItem: o.items[0]?.name || "",
  };
}

export function createAdminToolExecutor(
  getStore: () => AdminStore,
  onProposeAction: (proposal: PendingAiProposal) => void
): ToolHandler {
  // Always read the latest hydrated store ref so long-lived Live WebSocket sessions never see stale empty arrays.
  const getFreshStore = async (waitForData = true): Promise<AdminStore> => {
    let s = getStore();
    if (waitForData && s.loading) {
      const deadline = Date.now() + 4000;
      while (getStore().loading && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 150));
      }
      s = getStore();
    }
    return s;
  };

  return async (name, args) => {
    const a = args || {};
    const store = await getFreshStore(true);

    if (name === "get_store_overview") {
      const startToday = new Date();
      startToday.setHours(0, 0, 0, 0);
      const t0 = startToday.getTime();
      const d7 = Date.now() - 7 * 86400000;
      const d30 = Date.now() - 30 * 86400000;

      const valid = store.orders.items.filter((o) => !o.failed && o.status !== "Cancelled");
      const todayOrders = valid.filter((o) => new Date(o.date).getTime() >= t0);
      const orders7 = valid.filter((o) => new Date(o.date).getTime() >= d7);
      const orders30 = valid.filter((o) => new Date(o.date).getTime() >= d30);
      const pending = store.orders.items.filter((o) => !o.failed && o.status === "Pending");
      const stale24h = pending.filter((o) => Date.now() - new Date(o.date).getTime() > 86400000);
      const highRisk = pending.filter((o) => o.fraudRiskLevel === "high" || o.fraudRiskLevel === "critical");
      const lowLimit = Number(store.settings.lowStockLimit || 5);
      const lowStock = store.products.items.filter((p) => p.active && productTotalStock(p) <= lowLimit);

      return {
        ok: true,
        storeName: store.settings.storeName,
        today: { orders: todayOrders.length, revenue: todayOrders.reduce((s, o) => s + Number(o.grand || 0), 0) },
        last7d: { orders: orders7.length, revenue: orders7.reduce((s, o) => s + Number(o.grand || 0), 0) },
        last30d: { orders: orders30.length, revenue: orders30.reduce((s, o) => s + Number(o.grand || 0), 0) },
        queues: {
          pendingOrders: pending.length,
          stalePendingOver24h: stale24h.length,
          highRiskPendingOrders: highRisk.length,
          lowStockProducts: lowStock.length,
          pendingReviews: store.reviews.items.filter((r) => !r.approved).length,
        },
        counts: {
          products: store.products.items.length,
          categories: store.categories.items.length,
          brands: store.brands.items.length,
          customers: store.customers.length,
          promos: store.promos.items.filter((p) => p.active).length,
          zones: store.zones.items.length,
        },
        categories: store.categories.items.map((c) => ({
          id: c.id,
          name: c.name,
          brandId: c.brandId,
          active: c.active,
        })),
      };
    }

    if (name === "query_orders") {
      if (!store.hasPerm("orders", "view")) return { ok: false, error: "Permission denied for orders." };
      const limit = Math.min(30, Math.max(1, Number(a.limit) || 15));
      const search = String(a.search || "").trim().toLowerCase();
      const status = String(a.status || "").trim();
      const district = String(a.district || "").trim().toLowerCase();
      const highRiskOnly = Boolean(a.highRiskOnly);
      const failedOnly = Boolean(a.failedOnly);

      const rows = store.orders.items.filter((o) => {
        if (failedOnly && !o.failed) return false;
        if (!failedOnly && status && o.status.toLowerCase() !== status.toLowerCase()) return false;
        if (district && !String(o.district || "").toLowerCase().includes(district)) return false;
        if (highRiskOnly && o.fraudRiskLevel !== "high" && o.fraudRiskLevel !== "critical") return false;
        if (search) {
          const hay = `${o.id} ${o.customerName} ${o.customerPhone} ${o.district} ${o.items.map((i) => i.name).join(" ")}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      return {
        ok: true,
        totalMatches: rows.length,
        returned: Math.min(rows.length, limit),
        orders: rows.slice(0, limit).map(compactOrder),
      };
    }

    if (name === "get_order_details") {
      if (!store.hasPerm("orders", "view")) return { ok: false, error: "Permission denied for orders." };
      const id = String(a.orderId || "").trim();
      const o = store.orders.items.find((x) => x.id.toLowerCase() === id.toLowerCase());
      if (!o) return { ok: false, error: `Order "${id}" not found.` };
      return {
        ok: true,
        order: {
          ...compactOrder(o),
          address: `${o.address}, ${o.upazila}, ${o.district}, ${o.division}`,
          subtotal: o.subtotal,
          deliveryCharge: o.deliveryCharge,
          promoCode: o.promoCode || "",
          promoDiscount: o.promoDiscount || 0,
          trxId: o.trxId || "",
          note: o.note || "",
          cancelReason: o.cancelReason || "",
          items: o.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price, color: i.color, size: i.size })),
          fraudSummary: o.fraudCheck
            ? {
                code: o.fraudCheck.primaryCondition.code,
                riskLevel: o.fraudCheck.primaryCondition.riskLevel,
                labelBn: o.fraudCheck.primaryCondition.labelBn,
                actionBn: o.fraudCheck.primaryCondition.actionBn,
                successRate: o.fraudCheck.overall.successRate,
              }
            : null,
        },
      };
    }

    if (name === "query_products") {
      if (!store.hasPerm("products", "view")) return { ok: false, error: "Permission denied for products." };
      const limit = Math.min(30, Math.max(1, Number(a.limit) || 15));
      const search = String(a.search || "").trim().toLowerCase();
      const brandId = String(a.brandId || "").trim();
      const lowLimit = Number(store.settings.lowStockLimit || 5);

      const rows = store.products.items.filter((p) => {
        if (brandId && p.brandId !== brandId) return false;
        if (a.activeOnly && !p.active) return false;
        if (a.flashOnly && Number(p.flash || 0) <= 0) return false;
        if (a.lowStockOnly && productTotalStock(p) > lowLimit) return false;
        if (search) {
          const hay = `${p.name} ${p.sku} ${p.tags || ""} ${p.seoKeywords || ""}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });

      return {
        ok: true,
        totalMatches: rows.length,
        products: rows.slice(0, limit).map((p) => {
          const finalPrice = Math.max(0, Number(p.price || 0) - Number(p.flash || 0));
          const cost = Number(p.cost || 0);
          const marginPct = finalPrice > 0 && cost > 0 ? Math.round(((finalPrice - cost) / finalPrice) * 100) : null;
          return {
            id: p.id,
            name: p.name,
            sku: p.sku,
            brand: store.brandName(p.brandId),
            price: p.price,
            flashDiscount: p.flash,
            sellingPrice: finalPrice,
            cost,
            marginPct,
            stock: productTotalStock(p),
            active: p.active,
            featured: p.featured,
            variantsCount: p.variants?.length || 0,
          };
        }),
      };
    }

    if (name === "query_customers") {
      if (!store.hasPerm("orders", "view")) return { ok: false, error: "Permission denied for customers." };
      const limit = Math.min(30, Math.max(1, Number(a.limit) || 15));
      const seg = String(a.segment || "").trim().toLowerCase();
      const search = String(a.search || "").trim().toLowerCase();
      const rows = store.customers.filter((c) => {
        if (seg && c.segment.toLowerCase() !== seg) return false;
        if (search && !`${c.name} ${c.phone} ${c.district}`.toLowerCase().includes(search)) return false;
        return true;
      });
      return {
        ok: true,
        totalMatches: rows.length,
        customers: rows.slice(0, limit).map((c) => ({
          name: c.name,
          phone: c.phone,
          district: c.district,
          segment: c.segment,
          orders: c.valid.length,
          spent: c.spent,
          lastOrder: c.last.slice(0, 10),
        })),
      };
    }

    if (name === "run_custom_lab_query") {
      const metric = String(a.metric || "revenue") as LabMetric;
      const dimension = String(a.dimension || "district") as LabDim;
      if (!METRICS.some((m) => m.id === metric)) {
        return { ok: false, error: `Invalid metric "${metric}". Allowed: ${METRICS.map((m) => m.id).join(", ")}` };
      }
      if (!DIMS.some((d) => d.id === dimension)) {
        return { ok: false, error: `Invalid dimension "${dimension}". Allowed: ${DIMS.map((d) => d.id).join(", ")}` };
      }
      const mode = a.mode === "all" ? "all" : "valid";
      const topN = Math.min(25, Math.max(1, Number(a.topN) || 10));
      const ctx = buildInsightsContext(store, Number(a.days) || 30, String(a.brandId || "all"));
      const result = explore(ctx, metric, dimension, mode, topN);
      return { ok: true, metric, dimension, days: Number(a.days) || 30, mode, result };
    }

    if (name === "run_prebuilt_insight") {
      const ctx = buildInsightsContext(store, Number(a.days) || 30, String(a.brandId || "all"));
      const id = String(a.insightId || "").trim();
      if (id && insightMap.has(id)) {
        const ins = insightMap.get(id)!;
        return { ok: true, id: ins.id, title: ins.title, group: ins.group, why: ins.why, result: ins.run(ctx) };
      }
      const q = String(a.query || "").trim().toLowerCase();
      const matches = INSIGHTS.filter((i) => !q || `${i.id} ${i.title} ${i.why} ${i.group}`.toLowerCase().includes(q)).slice(0, 8);
      if (matches.length === 1) {
        const ins = matches[0];
        return { ok: true, id: ins.id, title: ins.title, group: ins.group, result: ins.run(ctx) };
      }
      return {
        ok: true,
        matches: matches.map((m) => ({ id: m.id, title: m.title, group: m.group, why: m.why })),
        hint: "Call run_prebuilt_insight again with an exact insightId.",
      };
    }

    if (name === "query_marketing_and_reviews") {
      const pendingOnly = Boolean(a.pendingReviewsOnly);
      return {
        ok: true,
        promos: store.promos.items.slice(0, 20).map((p) => ({
          code: p.code,
          type: p.discountType,
          value: p.value,
          minSpend: p.minSpend,
          active: p.active,
          visibility: p.visibility,
        })),
        bannersCount: store.banners.items.length,
        sectionsCount: store.sections.items.length,
        videoReviewsCount: store.customerVideos.items.length,
        reviews: store.reviews.items
          .filter((r) => !pendingOnly || !r.approved)
          .slice(0, 15)
          .map((r) => ({ id: r.id, name: r.name, rating: r.rating, approved: r.approved, text: r.text.slice(0, 140) })),
      };
    }

    if (name === "navigate_admin_page") {
      const raw = String(a.path || "").trim();
      const resolved = resolveNavPath(raw);
      if (!resolved) {
        return {
          ok: false,
          error: `Navigation to "${raw}" is not recognized. Allowed pages: ${Array.from(ALLOWED_NAV_PATHS).join(", ")}`,
        };
      }
      go(resolved);
      return { ok: true, navigatedTo: resolved };
    }

    // ── Non-delete write proposals (ALWAYS require manual admin Approve click) ──
    if (name === "propose_order_status_update") {
      if (!store.hasPerm("orders", "edit")) return { ok: false, error: "Permission denied: cannot edit orders." };
      const orderId = String(a.orderId || "").trim();
      const nextStatus = String(a.nextStatus || "").trim() as Status;
      const o = store.orders.items.find((x) => x.id.toLowerCase() === orderId.toLowerCase());
      if (!o) return { ok: false, error: `Order "${orderId}" not found.` };
      if (!(nextStatus in STAGE_RANK)) return { ok: false, error: `Invalid status "${nextStatus}".` };
      if (nextStatus !== "Cancelled" && (o.status === "Cancelled" || STAGE_RANK[o.status] >= STAGE_RANK[nextStatus])) {
        return { ok: false, error: `Forward-only guard: cannot move ${o.id} from ${o.status} to ${nextStatus}.` };
      }
      const risky = nextStatus === "Confirmed" && (o.fraudRiskLevel === "high" || o.fraudRiskLevel === "critical");
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_order_status_update",
        title: `Order ${o.id}: ${o.status} → ${nextStatus}`,
        summary: `${o.customerName} (${o.customerPhone}) • ৳${o.grand}${a.reason ? ` • Reason: ${String(a.reason)}` : ""}`,
        warning: risky ? "⚠️ High/Critical fraud risk saved on this order — verify by phone before confirming!" : undefined,
        payload: { orderId: o.id, nextStatus, reason: String(a.reason || "") },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id, message: "Confirmation card shown to admin." };
    }

    if (name === "propose_order_note_update") {
      if (!store.hasPerm("orders", "edit")) return { ok: false, error: "Permission denied: cannot edit orders." };
      const orderId = String(a.orderId || "").trim();
      const o = store.orders.items.find((x) => x.id.toLowerCase() === orderId.toLowerCase());
      if (!o) return { ok: false, error: `Order "${orderId}" not found.` };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_order_note_update",
        title: `Update courier / note on ${o.id}`,
        summary: [
          a.courierName && `Courier: ${String(a.courierName)}`,
          a.trackingNumber && `Tracking: ${String(a.trackingNumber)}`,
          a.note && `Note: ${String(a.note)}`,
        ].filter(Boolean).join(" • ") || "Update order fields",
        payload: {
          orderId: o.id,
          courierName: a.courierName !== undefined ? String(a.courierName) : undefined,
          trackingNumber: a.trackingNumber !== undefined ? String(a.trackingNumber) : undefined,
          trackingUrl: a.trackingUrl !== undefined ? String(a.trackingUrl) : undefined,
          note: a.note !== undefined ? String(a.note) : undefined,
        },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_approve_review") {
      if (!store.hasPerm("reviews", "edit")) return { ok: false, error: "Permission denied: cannot edit reviews." };
      const reviewId = String(a.reviewId || "").trim();
      const rev = store.reviews.items.find((r) => r.id === reviewId);
      if (!rev) return { ok: false, error: `Review "${reviewId}" not found.` };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_approve_review",
        title: `Approve review by ${rev.name}`,
        summary: `Rating ${rev.rating}/5 • "${rev.text.slice(0, 90)}"`,
        payload: { reviewId: rev.id },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_create_promo") {
      if (!store.hasPerm("promos", "create")) return { ok: false, error: "Permission denied: cannot create promos." };
      if (!hasFeature("prm")) return { ok: false, error: "Promo feature is locked on this package." };
      const code = String(a.code || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
      if (!code) return { ok: false, error: "Invalid promo code." };
      const discountType = a.discountType === "Percent" ? "Percent" : "Flat";
      const discountValue = Math.max(1, Number(a.discountValue) || 0);
      const minSpend = Math.max(0, Number(a.minSpend) || 0);
      const isPublic = Boolean(a.isPublic);
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_create_promo",
        title: `Create promo code ${code}`,
        summary: `${discountType === "Percent" ? `${discountValue}%` : `৳${discountValue}`} off • Min spend ৳${minSpend} • ${isPublic ? "Public" : "Private"}`,
        payload: { code, discountType, discountValue, minSpend, isPublic },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_teach_ai_rule") {
      const rule = String(a.rule || "").trim();
      if (!rule) return { ok: false, error: "Rule text is empty." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_teach_ai_rule",
        title: "Save new AI Brain rule",
        summary: rule,
        payload: { rule },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_update_product") {
      if (!store.hasPerm("products", "edit")) return { ok: false, error: "Permission denied: cannot edit products." };
      const pid = String(a.productId || "").trim();
      const q = String(a.search || "").trim().toLowerCase();
      let prod = pid ? store.products.items.find((x) => x.id === pid) : undefined;
      if (!prod && q) {
        const matches = store.products.items.filter((x) =>
          `${x.name} ${x.sku}`.toLowerCase().includes(q)
        );
        if (matches.length === 1) prod = matches[0];
        else if (matches.length > 1) {
          return {
            ok: false,
            error: `Multiple products matched "${q}". Specify productId.`,
            matches: matches.slice(0, 6).map((m) => ({ id: m.id, name: m.name, sku: m.sku, price: m.price })),
          };
        }
      }
      if (!prod) return { ok: false, error: `Product not found (${pid || q}).` };
      const patch: Record<string, unknown> = {};
      if (a.name !== undefined) patch.name = String(a.name).trim();
      if (a.price !== undefined) patch.price = Math.max(0, Number(a.price));
      if (a.flash !== undefined) patch.flash = Math.max(0, Number(a.flash));
      if (a.cost !== undefined) patch.cost = Math.max(0, Number(a.cost));
      if (a.active !== undefined) patch.active = Boolean(a.active);
      if (a.featured !== undefined) patch.featured = Boolean(a.featured);
      if (a.desc !== undefined) patch.desc = String(a.desc);
      if (a.tags !== undefined) patch.tags = String(a.tags);
      if (a.seoKeywords !== undefined) patch.seoKeywords = String(a.seoKeywords);
      if (Object.keys(patch).length === 0) return { ok: false, error: "No product fields provided to update." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_update_product",
        title: `Update product: ${prod.name}`,
        summary: Object.entries(patch).map(([k, v]) => `${k}: ${String(v).slice(0, 48)}`).join(" • "),
        payload: { productId: prod.id, patch },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_create_product") {
      if (!store.hasPerm("products", "create")) return { ok: false, error: "Permission denied: cannot create products." };
      const pName = String(a.name || "").trim();
      const price = Math.max(0, Number(a.price));
      if (!pName || !Number.isFinite(price)) return { ok: false, error: "Valid product name and price are required." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_create_product",
        title: `Create product: ${pName}`,
        summary: `৳${price}${a.flash ? ` (-৳${Number(a.flash)} flash)` : ""} • ${a.active === false ? "Inactive" : "Active"}`,
        payload: {
          name: pName,
          price,
          flash: Math.max(0, Number(a.flash || 0)),
          cost: Math.max(0, Number(a.cost || 0)),
          categoryId: String(a.categoryId || "").trim(),
          brandId: String(a.brandId || "main").trim() || "main",
          desc: String(a.desc || "").trim(),
          tags: String(a.tags || "").trim(),
          active: a.active !== false,
        },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_toggle_item_active") {
      const kind = String(a.kind || "").trim().toLowerCase();
      const itemId = String(a.itemId || "").trim();
      const active = Boolean(a.active);
      const permMap: Record<string, string> = {
        product: "products",
        promo: "promos",
        banner: "banners",
        section: "sections",
        video: "reviews",
      };
      const mod = permMap[kind];
      if (!mod) return { ok: false, error: `Invalid kind "${kind}". Use product | promo | banner | section | video.` };
      if (!store.hasPerm(mod, "edit")) return { ok: false, error: `Permission denied: cannot edit ${mod}.` };
      let label = itemId;
      let resolvedId = itemId;
      if (kind === "product") {
        const x = store.products.items.find((i) => i.id === itemId);
        if (!x) return { ok: false, error: `Product "${itemId}" not found.` };
        label = x.name;
      } else if (kind === "promo") {
        const x = store.promos.items.find((i) => i.id === itemId || i.code.toLowerCase() === itemId.toLowerCase());
        if (!x) return { ok: false, error: `Promo "${itemId}" not found.` };
        label = x.code;
        resolvedId = x.id;
      } else if (kind === "banner") {
        const x = store.banners.items.find((i) => i.id === itemId);
        if (!x) return { ok: false, error: `Banner "${itemId}" not found.` };
        label = x.title || x.id;
      } else if (kind === "section") {
        const x = store.sections.items.find((i) => i.id === itemId);
        if (!x) return { ok: false, error: `Section "${itemId}" not found.` };
        label = x.title || x.id;
      } else if (kind === "video") {
        const x = store.customerVideos.items.find((i) => i.id === itemId);
        if (!x) return { ok: false, error: `Video "${itemId}" not found.` };
        label = x.title || x.id;
      }
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_toggle_item_active",
        title: `${active ? "Activate" : "Deactivate"} ${kind}: ${label}`,
        summary: `Set active = ${active ? "true" : "false"} (no delete)`,
        payload: { kind, itemId: resolvedId, active },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_create_category") {
      if (!store.hasPerm("categories", "create")) return { ok: false, error: "Permission denied: cannot create categories." };
      const cName = String(a.name || "").trim();
      if (!cName) return { ok: false, error: "Category name is required." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_create_category",
        title: `Create category: ${cName}`,
        summary: `Active: ${a.active === false ? "No" : "Yes"}`,
        payload: { name: cName, active: a.active !== false },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_update_delivery_zone") {
      if (!store.hasPerm("delivery", "edit")) return { ok: false, error: "Permission denied: cannot edit delivery zones." };
      const zid = String(a.zoneId || "").trim();
      const zName = String(a.name || "").trim();
      let zone = zid ? store.zones.items.find((z) => z.id === zid) : undefined;
      if (!zone && zName) {
        zone = store.zones.items.find((z) => z.name.toLowerCase().includes(zName.toLowerCase()));
      }
      if (!zone) {
        return {
          ok: false,
          error: `Delivery zone not found (${zid || zName}).`,
          availableZones: store.zones.items.map((z) => ({ id: z.id, name: z.name, charge: z.charge })),
        };
      }
      const patch: Partial<Zone> = {};
      if (a.charge !== undefined && Number.isFinite(Number(a.charge))) patch.charge = Math.max(0, Number(a.charge));
      if (zid && zName) patch.name = zName;
      if (Object.keys(patch).length === 0) return { ok: false, error: "Provide charge (or new name with zoneId) to update." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_update_delivery_zone",
        title: `Update delivery zone: ${zone.name}`,
        summary: [
          patch.charge !== undefined && `Charge: ৳${zone.charge} → ৳${patch.charge}`,
          patch.name && `Name: ${patch.name}`,
        ].filter(Boolean).join(" • "),
        payload: { zoneId: zone.id, patch },
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "consult_page_master") {
      return consultPageMaster(String(a.page || ""), String(a.question || ""));
    }

    if (name === "ui_click_action") {
      let extra: Record<string, any> = {};
      if (a.payload_json) {
        try { extra = JSON.parse(String(a.payload_json)); } catch {}
      }
      return await runVisualClick(String(a.action_id || ""), extra);
    }

    if (name === "ui_fill_field_animated") {
      return await runVisualTypeField(String(a.field_id || ""), String(a.value ?? ""));
    }

    if (name === "list_categories") {
      return {
        ok: true,
        count: store.categories.items.length,
        categories: store.categories.items.map((c) => ({
          id: c.id,
          name: c.name,
          brandId: c.brandId,
          active: c.active,
        })),
      };
    }

    if (name === "select_product_categories") {
      const raw = a.category_names;
      const names = Array.isArray(raw)
        ? raw.map((x) => String(x || "").trim()).filter(Boolean)
        : String(raw || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!names.length) return { ok: false, error: "Provide at least one category name in category_names." };
      const autoCreate = a.auto_create_missing !== false;
      const replace = Boolean(a.replace);

      const selectedExisting: string[] = [];
      const autoCreated: string[] = [];
      const allCats = store.categories.items;
      for (const n of names) {
        const lower = n.toLowerCase();
        const found =
          allCats.find((c) => c.name.trim().toLowerCase() === lower) ||
          allCats.find((c) => c.name.toLowerCase().includes(lower) || lower.includes(c.name.trim().toLowerCase()));
        if (found) selectedExisting.push(found.name);
        else if (autoCreate) autoCreated.push(n);
      }

      const res = await runVisualClick("select_product_categories", {
        category_names: names,
        auto_create_missing: autoCreate,
        replace,
      });
      return {
        ok: res.ok,
        selected_existing: selectedExisting,
        auto_created: autoCreated,
        message: res.message,
      };
    }

    if (name === "trigger_product_ai_description") {
      return await runVisualClick("trigger_ai_description", { idea_brief: String(a.idea_brief || "") });
    }

    if (name === "get_editable_settings") {
      const s = store.settings;
      return {
        ok: true,
        seo: {
          seoTitle: s.seoTitle || "",
          seoDesc: s.seoDesc || "",
          seoKeywords: s.seoKeywords || "",
          canonical: s.canonical || "",
          gsc: s.gsc || "",
        },
        pickupStock: {
          pickup: Boolean(s.pickup),
          pickupAddress: s.pickupAddress || "",
          pickupMap: s.pickupMap || "",
          lowStockLimit: Number(s.lowStockLimit ?? 5),
        },
        note: "Telegram bots, API keys, Store identity, Contact/Social, Messaging apps, and Payments/Crypto are strictly explain-only (read-only).",
      };
    }

    if (name === "propose_update_seo_settings") {
      if (!store.hasPerm("settings", "edit")) return { ok: false, error: "Permission denied: cannot edit SEO settings." };
      const patch: Record<string, string> = {};
      if (a.seoTitle !== undefined) patch.seoTitle = String(a.seoTitle).trim();
      if (a.seoDesc !== undefined) patch.seoDesc = String(a.seoDesc).trim();
      if (a.seoKeywords !== undefined) patch.seoKeywords = String(a.seoKeywords).trim();
      if (a.canonical !== undefined) patch.canonical = String(a.canonical).trim();
      if (a.gsc !== undefined) patch.gsc = String(a.gsc).trim();
      if (Object.keys(patch).length === 0) return { ok: false, error: "Provide at least one SEO field to update." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_update_seo_settings",
        title: "Update Google & SEO Settings",
        summary: Object.entries(patch).map(([k, v]) => `${k}: ${v.slice(0, 60)}${v.length > 60 ? "…" : ""}`).join(" • "),
        payload: patch,
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_update_pickup_stock_settings") {
      if (!store.hasPerm("settings", "edit")) return { ok: false, error: "Permission denied: cannot edit Pickup & Stock settings." };
      const patch: Record<string, string | number | boolean> = {};
      if (a.pickup !== undefined) patch.pickup = Boolean(a.pickup);
      if (a.pickupAddress !== undefined) patch.pickupAddress = String(a.pickupAddress).trim();
      if (a.pickupMap !== undefined) patch.pickupMap = String(a.pickupMap).trim();
      if (a.lowStockLimit !== undefined && Number.isFinite(Number(a.lowStockLimit))) {
        patch.lowStockLimit = Math.max(0, Math.round(Number(a.lowStockLimit)));
      }
      if (Object.keys(patch).length === 0) return { ok: false, error: "Provide at least one Pickup or Stock field to update." };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_update_pickup_stock_settings",
        title: "Update Pickup & Stock Settings",
        summary: Object.entries(patch).map(([k, v]) => `${k}: ${String(v).slice(0, 60)}`).join(" • "),
        payload: patch,
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    if (name === "propose_update_repeat_reward") {
      if (!store.hasPerm("promos", "edit")) return { ok: false, error: "Permission denied: cannot edit promos/repeat reward." };
      const cur = store.settings;
      const patch = {
        repeatEnabled: a.repeatEnabled !== undefined ? Boolean(a.repeatEnabled) : cur.repeatEnabled,
        repeatType: a.repeatType === "Percent" ? "Percent" : (a.repeatType === "Flat" ? "Flat" : (cur.repeatType || "Flat")),
        repeatValue: a.repeatValue !== undefined ? Math.max(0, Number(a.repeatValue)) : Number(cur.repeatValue || 0),
        repeatCap: a.repeatCap !== undefined ? Math.max(0, Number(a.repeatCap)) : Number(cur.repeatCap || 0),
        repeatDays: a.repeatDays !== undefined ? Math.max(1, Math.round(Number(a.repeatDays))) : Number(cur.repeatDays || 30),
        repeatMin: a.repeatMin !== undefined ? Math.max(0, Number(a.repeatMin)) : Number(cur.repeatMin || 0),
        repeatFreeShip: a.repeatFreeShip !== undefined ? Boolean(a.repeatFreeShip) : cur.repeatFreeShip,
      };
      const proposal: PendingAiProposal = {
        id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tool: "propose_update_repeat_reward",
        title: `Update Repeat-Customer Reward (${patch.repeatEnabled ? "ON" : "OFF"})`,
        summary: `${patch.repeatType === "Percent" ? `${patch.repeatValue}%` : `৳${patch.repeatValue}`} off · ${patch.repeatDays} days · Min ৳${patch.repeatMin}${patch.repeatFreeShip ? " + Free Delivery" : ""}`,
        payload: patch,
        status: "pending",
      };
      onProposeAction(proposal);
      return { ok: true, pendingConfirmation: true, proposalId: proposal.id };
    }

    return { ok: false, error: `Unknown or forbidden tool "${name}". Delete and settings-write actions are disabled.` };
  };
}

/**
 * Executes an approved non-delete proposal after the admin clicks Approve.
 */
export async function executeApprovedProposal(store: AdminStore, prop: PendingAiProposal): Promise<void> {
  const p = prop.payload;
  if (prop.tool === "propose_order_status_update") {
    const id = String(p.orderId);
    const nextStatus = String(p.nextStatus) as Status;
    const patch: Partial<Order> = { status: nextStatus };
    if (nextStatus === "Delivered") patch.payStatus = "Paid";
    if (nextStatus === "Cancelled" && p.reason) patch.cancelReason = String(p.reason);
    store.orders.update(id, patch);
    store.log(`AI approved: ${id} → ${nextStatus}`, id);
    store.toast(`${id} → ${nextStatus} ✔`);
    return;
  }

  if (prop.tool === "propose_order_note_update") {
    const id = String(p.orderId);
    const patch: Partial<Order> = {};
    if (p.courierName !== undefined) patch.courierName = String(p.courierName);
    if (p.trackingNumber !== undefined) patch.trackingNumber = String(p.trackingNumber);
    if (p.trackingUrl !== undefined) patch.trackingUrl = String(p.trackingUrl);
    if (p.note !== undefined) patch.note = String(p.note);
    store.orders.update(id, patch);
    store.log(`AI approved courier/note update`, id);
    store.toast(`${id} updated ✔`);
    return;
  }

  if (prop.tool === "propose_approve_review") {
    const id = String(p.reviewId);
    store.reviews.update(id, { approved: true });
    store.log(`AI approved review`, id);
    store.toast("Review approved ✔");
    return;
  }

  if (prop.tool === "propose_create_promo") {
    const newPromo: Promo = {
      id: `prm-${Date.now()}`,
      code: String(p.code),
      visibility: p.isPublic ? "Public" : "Private",
      discountType: p.discountType === "Percent" ? "Percent" : "Flat",
      value: Number(p.discountValue || 0),
      minSpend: Number(p.minSpend || 0),
      freeDelivery: false,
      brandId: "all",
      active: true,
      note: "Created via Admin AI Copilot",
    };
    store.promos.add(newPromo);
    store.log(`AI created promo ${newPromo.code}`, newPromo.id);
    store.toast(`Promo ${newPromo.code} created ✔`);
    return;
  }

  if (prop.tool === "propose_teach_ai_rule") {
    const rule = String(p.rule || "").trim();
    if (!rule) return;
    const cur = store.settings.adminCopilot || { sop: "", learnedRules: [], templates: [], defaultLang: "bn" as const };
    if (cur.learnedRules.includes(rule)) {
      store.toast("Rule already exists");
      return;
    }
    const res = await store.setSettings({
      adminCopilot: { ...cur, learnedRules: [...cur.learnedRules, rule] },
    });
    if (res.ok) store.toast("New rule saved to AI Brain ✔");
    else store.toast(res.error || "Failed to save rule", "err");
    return;
  }

  if (prop.tool === "propose_update_product") {
    const id = String(p.productId);
    const patch = (p.patch || {}) as Partial<Product>;
    store.products.update(id, patch);
    store.log("AI approved product update", id);
    store.toast("Product updated ✔");
    return;
  }

  if (prop.tool === "propose_create_product") {
    const id = `prd-${Date.now()}`;
    const newProduct: Product = {
      id,
      name: String(p.name),
      sku: `AI-${Date.now().toString(36).toUpperCase().slice(-5)}`,
      brandId: String(p.brandId || "main"),
      catIds: p.categoryId ? [String(p.categoryId)] : [],
      price: Number(p.price || 0),
      cost: Number(p.cost || 0),
      flash: Number(p.flash || 0),
      active: p.active !== false,
      featured: false,
      addOnce: false,
      emoji: "📦",
      hue: 230,
      desc: String(p.desc || ""),
      variants: [{ color: "Default", hex: "#0f172a", sizes: { "Free Size": 10 } }],
      tags: String(p.tags || ""),
      views: 0,
      created: new Date().toISOString(),
    };
    store.products.add(newProduct);
    store.log(`AI created product ${newProduct.name}`, id);
    store.toast(`Product created ✔`);
    return;
  }

  if (prop.tool === "propose_toggle_item_active") {
    const kind = String(p.kind);
    const id = String(p.itemId);
    const active = Boolean(p.active);
    if (kind === "product") store.products.update(id, { active });
    else if (kind === "promo") store.promos.update(id, { active });
    else if (kind === "banner") store.banners.update(id, { active });
    else if (kind === "section") store.sections.update(id, { active });
    else if (kind === "video") store.customerVideos.update(id, { active });
    store.log(`AI toggled ${kind} active=${active}`, id);
    store.toast(`${kind} ${active ? "activated" : "deactivated"} ✔`);
    return;
  }

  if (prop.tool === "propose_create_category") {
    const id = `cat-${Date.now()}`;
    const newCat: Category = {
      id,
      name: String(p.name),
      icon: "📁",
      brandId: "main",
      sort: store.categories.items.length + 1,
      active: p.active !== false,
    };
    store.categories.add(newCat);
    store.log(`AI created category ${newCat.name}`, id);
    store.toast(`Category "${newCat.name}" created ✔`);
    return;
  }

  if (prop.tool === "propose_update_delivery_zone") {
    const id = String(p.zoneId);
    const patch = (p.patch || {}) as Partial<Zone>;
    store.zones.update(id, patch);
    store.log("AI updated delivery zone", id);
    store.toast("Delivery zone updated ✔");
    return;
  }

  if (prop.tool === "propose_update_repeat_reward") {
    const res = await store.setSettings({
      repeatEnabled: Boolean(p.repeatEnabled),
      repeatType: p.repeatType === "Percent" ? "Percent" : "Flat",
      repeatValue: Number(p.repeatValue || 0),
      repeatCap: Number(p.repeatCap || 0),
      repeatDays: Number(p.repeatDays || 30),
      repeatMin: Number(p.repeatMin || 0),
      repeatFreeShip: Boolean(p.repeatFreeShip),
    });
    if (res.ok) {
      store.log("AI updated Repeat-Customer Reward", "Promos");
      store.toast("Repeat-Customer Reward updated ✔");
    } else {
      store.toast(res.error || "Failed to update Repeat-Customer Reward", "err");
    }
    return;
  }

  if (prop.tool === "propose_update_seo_settings") {
    const patch: Record<string, string> = {};
    for (const k of ["seoTitle", "seoDesc", "seoKeywords", "canonical", "gsc"] as const) {
      if (p[k] !== undefined) patch[k] = String(p[k]);
    }
    const res = await store.setSettings(patch);
    if (res.ok) {
      store.log("AI updated Google & SEO settings", "Settings");
      store.toast("Google & SEO settings updated ✔");
    } else {
      store.toast(res.error || "Failed to update SEO settings", "err");
    }
    return;
  }

  if (prop.tool === "propose_update_pickup_stock_settings") {
    const patch: Record<string, string | number | boolean> = {};
    if (p.pickup !== undefined) patch.pickup = Boolean(p.pickup);
    if (p.pickupAddress !== undefined) patch.pickupAddress = String(p.pickupAddress);
    if (p.pickupMap !== undefined) patch.pickupMap = String(p.pickupMap);
    if (p.lowStockLimit !== undefined) patch.lowStockLimit = Math.max(0, Math.round(Number(p.lowStockLimit)));
    const res = await store.setSettings(patch);
    if (res.ok) {
      store.log("AI updated Pickup & Stock settings", "Settings");
      store.toast("Pickup & Stock settings updated ✔");
    } else {
      store.toast(res.error || "Failed to update Pickup & Stock settings", "err");
    }
  }
}
