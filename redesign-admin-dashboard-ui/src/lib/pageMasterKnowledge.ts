/**
 * Local Page-Master Blueprint Registry for ALL Admin Panel pages.
 *
 * Every Admin page has a complete local knowledge map (tabs, buttons, fields,
 * workflows, visual action IDs, visual field IDs, and safety rules) so:
 *  1) Each Page AI is the true Master of its own page.
 *  2) Global Master AI can call `consult_page_master(page, question)` locally (<1ms, 0 network calls)
 *     whenever it needs exact knowledge of how a page works.
 */

export interface PageMasterBlueprint {
  path: string;
  titleEn: string;
  titleBn: string;
  summary: string;
  tabsAndSections: string[];
  controlsAndButtons: string[];
  visualActions: string[];
  visualFields: string[];
  workflows: string[];
  safetyNote: string;
}

const DEFAULT_SAFETY = "NO DELETE/REMOVE/PURGE permissions anywhere. General /settings modifications are strictly blocked.";

export const PAGE_MASTER_BLUEPRINTS: Record<string, PageMasterBlueprint> = {
  "/dashboard": {
    path: "/dashboard",
    titleEn: "Dashboard",
    titleBn: "ড্যাশবোর্ড",
    summary: "Real-time overview of today's revenue, pending orders, low-stock alerts, profit snapshots, and quick store health metrics.",
    tabsAndSections: ["KPI Summary Cards", "Sales & Profit Trend Chart", "Recent Orders Feed", "Low Stock Alerts", "Quick Action Shortcuts"],
    controlsAndButtons: ["AI Briefing", "Date Range Selector", "Open Orders", "Open Products", "Open Insights"],
    visualActions: [],
    visualFields: [],
    workflows: [
      "Summarize today's revenue, pending orders, cancelled rate, and top priority actions.",
      "Route admin to /orders, /products, or /insights when deeper work is requested."
    ],
    safetyNote: DEFAULT_SAFETY
  },
  "/orders": {
    path: "/orders",
    titleEn: "Orders",
    titleBn: "অর্ডারস",
    summary: "Order lifecycle management: Pending, Confirmed, Processing, Shipped, Delivered, Cancelled, Steadfast courier booking, fraud check, invoice print.",
    tabsAndSections: ["Status Filter Tabs", "Search & District Filters", "Order Table", "Order Detail Drawer", "Fraud Risk Checker", "Steadfast Courier Dispatch"],
    controlsAndButtons: ["AI Triage", "Change Status", "Add Note", "Fraud Check", "Book Courier", "Print Invoice"],
    visualActions: [],
    visualFields: [],
    workflows: [
      "Triage pending orders older than 24 hours and flag high-risk fraud scores.",
      "Propose non-destructive order status changes or notes via approval card (never delete orders)."
    ],
    safetyNote: DEFAULT_SAFETY
  },
  "/products": {
    path: "/products",
    titleEn: "Products",
    titleBn: "প্রোডাক্টস",
    summary: "Full product catalog management: interactive Add/Edit modal, pricing, cost, flash discounts, SKU, color/size variants, gallery photos (auto-WebP compressed on upload + 1-click in-place R2 compression), rich HTML description, and SEO.",
    tabsAndSections: ["Product List & Search", "Basic Info Tab (Name, SKU, Price, Cost, Flash Discount, Category, Brand)", "Variants Tab (Colors, Sizes, Stock, Extra Price)", "Photos & Videos Tab (WebP auto-compress + 1-Click R2 Compress)", "Description Tab (Rich HTML & AI Description Studio)", "SEO Tab (Meta Title, Description, Keywords with inherited store keyword preview)"],
    controlsAndButtons: ["Add Product (data-ai-action='open_add_product')", "⚡ Auto SKU (data-ai-action='generate_product_sku')", "Category Chips (data-ai-cat-id) + Quick Add Category (data-ai-field='quick_category_name' / data-ai-action='quick_add_category')", "Edit Product", "AI Description (data-ai-action='trigger_ai_description', runs fast structured gemini-4-live)", "AI SEO (data-ai-action='trigger_ai_seo', runs gemini-4-live)", "1-Click Compress to WebP"],
    visualActions: ["open_add_product", "generate_product_sku", "select_product_categories", "quick_add_category", "trigger_ai_description", "trigger_ai_seo"],
    visualFields: ["name", "sku", "price", "cost", "flash_discount", "quick_category_name", "ai_desc_hint", "description"],
    workflows: [
      "INTERACTIVE ADD PRODUCT: First call ui_click_action('open_add_product') so the Add Product modal opens visually. Then ask the admin one question at a time for Name, Price, Cost, Flash Discount, etc. — and use ui_fill_field_animated(field_id, value) so the admin watches each value type in live!",
      "SKU AUTO-GENERATE BUTTON: NEVER invent or type a random SKU yourself! Always call ui_click_action('generate_product_sku') to click the real ⚡ Auto button (generatePermanentSku engine).",
      "CATEGORY SELECT & QUICK-CREATE: Always read existing categories via list_categories (or get_store_overview). Pick the categories requested by the admin OR infer the best fit from the product name, then call select_product_categories(category_names, auto_create_missing=true) so it selects existing categories visually OR quick-creates missing ones from the shortcut input.",
      "3.8 LIVE -> 4 LIVE FAST DESCRIPTION HANDOFF: Discuss the product concept/key features with the admin in 3.8 Live voice, then send ONLY a short rough idea brief via trigger_product_ai_description(idea_brief). The website switches to Tab '2. Rich Description', types idea_brief into ai_desc_hint, clicks ✨ AI Write, and gemini-4-live returns structured JSON immediately (~2-4s) via submit_product_description tool call which renders a clean responsive HTML product card automatically.",
      "PHOTOS: Always tell the admin clearly that uploading/attaching product photos is their manual step (photos are automatically compressed to WebP 1280px @ 0.82 before R2 upload).",
      "Never delete any product — editing existing products is allowed with confirmation."
    ],
    safetyNote: DEFAULT_SAFETY
  },
  "/promos": {
    path: "/promos",
    titleEn: "Promos & Coupons",
    titleBn: "প্রোমো ও কুপন",
    summary: "Manages BOTH regular/public/private coupon codes AND the **Repeat-Customer Reward** (auto-issued promo card shown after a customer completes an order on success.html & WhatsApp summary, stored in promos row __REPEATED_CFG__ / settings).",
    tabsAndSections: [
      "Repeat-Customer Reward Card (Banner at top showing On/Off, Discount Type, Value, Cap, Expiry Days, Min Spend, Free Shipping toggle)",
      "Repeat-Customer Reward Modal (Configure repeatEnabled, repeatType [Flat|Percent], repeatValue, repeatCap, repeatDays, repeatMin, repeatFreeShip)",
      "Public & Private Promo Codes Table",
      "Create/Edit Promo Modal (Code, Type, Value, Cap, Min Spend, Usage Limit, Expiry, Product/Category/District/Payment Restrictions)"
    ],
    controlsAndButtons: [
      "Configure Repeat Reward (data-ai-action='open_repeat_reward_modal')",
      "New Promo (data-ai-action='open_add_promo')",
      "Edit Promo",
      "Copy Code",
      "Save Repeat Config",
      "Discard Repeat Draft"
    ],
    visualActions: ["open_repeat_reward_modal", "open_add_promo"],
    visualFields: [],
    workflows: [
      "REPEAT-CUSTOMER REWARD SETUP: You DO have full knowledge & permission to configure the Repeat-Customer Reward! DO NOT say you lack access or create a regular promo code instead! First optionally call ui_click_action('open_repeat_reward_modal') so the admin sees the Repeat-Customer Reward dialog, confirm desired values (repeatEnabled, repeatType='Flat'|'Percent', repeatValue, repeatCap, repeatDays, repeatMin, repeatFreeShip), then call propose_update_repeat_reward(...) so the admin approves and saves it cleanly.",
      "REGULAR PROMO CREATION: Call ui_click_action('open_add_promo') or propose_create_promo(...) for standard public/private coupons."
    ],
    safetyNote: "NO delete of promos allowed. Repeat-Customer Reward updates ONLY via propose_update_repeat_reward with admin Approve click."
  },
  "/categories": {
    path: "/categories",
    titleEn: "Categories",
    titleBn: "ক্যাটাগরি",
    summary: "Storefront category hierarchy, icons/cover images, sort order, active toggle, and multi-brand shared category assignment.",
    tabsAndSections: ["Category Grid/Table", "Add/Edit Category Modal", "Shared Brand Assignment"],
    controlsAndButtons: ["Add Category", "Edit Category", "Toggle Active", "Reorder"],
    visualActions: [],
    visualFields: [],
    workflows: ["Guide organizing categories, shared brand visibility, and clean cover photos."],
    safetyNote: DEFAULT_SAFETY
  },
  "/brands": {
    path: "/brands",
    titleEn: "Multi-Brand Storefronts",
    titleBn: "ব্র্যান্ডস",
    summary: "Sub-brand storefronts with custom slugs, logos, theme colors, social links, and isolated or shared products/banners.",
    tabsAndSections: ["Brand List", "Add/Edit Brand Modal", "Theme Colors & Socials", "Slug History"],
    controlsAndButtons: ["Add Brand", "Edit Brand", "Copy Brand URL"],
    visualActions: [],
    visualFields: [],
    workflows: ["Explain how sub-brand slugs, shared categories, and canonical product URLs work."],
    safetyNote: DEFAULT_SAFETY
  },
  "/customers": {
    path: "/customers",
    titleEn: "Customers",
    titleBn: "কাস্টমার",
    summary: "Customer CRM derived from orders: lifetime spend, order count, VIP segments, at-risk churn detection, and WhatsApp win-back drafts.",
    tabsAndSections: ["VIP Customers", "At-Risk Customers", "Search by Phone/Name", "Order History Drawer"],
    controlsAndButtons: ["AI Win-Back", "WhatsApp Message", "View Customer Orders"],
    visualActions: [],
    visualFields: [],
    workflows: ["Identify VIP buyers and draft polite Bengali/English WhatsApp win-back messages for at-risk customers."],
    safetyNote: DEFAULT_SAFETY
  },
  "/reviews": {
    path: "/reviews",
    titleEn: "Product Reviews",
    titleBn: "প্রোডাক্ট রিভিউ",
    summary: "Customer-submitted product text/photo reviews moderation queue (Approve/Pending).",
    tabsAndSections: ["All Reviews", "Pending Approval", "Approved Reviews"],
    controlsAndButtons: ["Approve Review", "Filter by Product/Rating"],
    visualActions: [],
    visualFields: [],
    workflows: ["Spot pending high-value reviews and negative feedback needing store follow-up."],
    safetyNote: DEFAULT_SAFETY
  },
  "/video-reviews": {
    path: "/video-reviews",
    titleEn: "Customer Video Reviews",
    titleBn: "ভিডিও রিভিউ",
    summary: "Manage storefront Customer Reviews video cards (YouTube, Shorts, Vimeo, Facebook, Direct MP4) bundled into Chunk 0 cache.",
    tabsAndSections: ["Video List & Live Preview", "Add Video Form", "Reorder (Up/Down/Reset)", "Active Toggle"],
    controlsAndButtons: ["Add Video", "Move Up/Down", "Reset Order", "Toggle Active"],
    visualActions: [],
    visualFields: [],
    workflows: ["Guide adding clean YouTube/MP4 review URLs with short catchy titles."],
    safetyNote: DEFAULT_SAFETY
  },
  "/banners": {
    path: "/banners",
    titleEn: "Banners & Sliders",
    titleBn: "ব্যানার",
    summary: "Homepage hero slider banners with internal/outbound URLs, photo-locked hotspot areas, sort order, and active state.",
    tabsAndSections: ["Banner List", "Add/Edit Banner Modal", "Visual Area Hotspot Editor"],
    controlsAndButtons: ["Add Banner", "Edit Banner", "Reorder", "Toggle Active"],
    visualActions: [],
    visualFields: [],
    workflows: ["Guide designing responsive 1200x442 hero banners and clickable hotspot links."],
    safetyNote: DEFAULT_SAFETY
  },
  "/sections": {
    path: "/sections",
    titleEn: "Home Sections",
    titleBn: "হোম সেকশন",
    summary: "Homepage curated product carousels/grids mapped to categories or tags.",
    tabsAndSections: ["Sections List", "Add/Edit Section Modal"],
    controlsAndButtons: ["Add Section", "Edit Section", "Reorder"],
    visualActions: [],
    visualFields: [],
    workflows: ["Help organize seasonal or flash homepage sections cleanly."],
    safetyNote: DEFAULT_SAFETY
  },
  "/delivery": {
    path: "/delivery",
    titleEn: "Delivery Zones",
    titleBn: "ডেলিভারি জোন",
    summary: "District-based shipping charge rules used live on checkout (supports Chattogram/Chittagong aliases & JSON districts).",
    tabsAndSections: ["Zones List", "Add/Edit Zone Modal"],
    controlsAndButtons: ["Add Zone", "Edit Zone"],
    visualActions: [],
    visualFields: [],
    workflows: ["Explain Inside Dhaka / Outside Dhaka / district-specific charge setup."],
    safetyNote: DEFAULT_SAFETY
  },
  "/addons": {
    path: "/addons",
    titleEn: "Checkout Add-Ons",
    titleBn: "অ্যাডঅন",
    summary: "Optional gift wrap, express handling, or add-once upsell items displayed on checkout.",
    tabsAndSections: ["Add-Ons List", "Add/Edit Modal"],
    controlsAndButtons: ["Add Add-On", "Edit Add-On", "Toggle Active"],
    visualActions: [],
    visualFields: [],
    workflows: ["Suggest profitable low-friction add-ons like gift wrap or warranty."],
    safetyNote: DEFAULT_SAFETY
  },
  "/insights": {
    path: "/insights",
    titleEn: "Insights Lab",
    titleBn: "ইনসাইটস",
    summary: "90+ in-memory analytics reports across revenue, profit margins, district cancellations, payment breakdown, SKU velocity, and cohorts.",
    tabsAndSections: ["Insight Catalog", "Interactive Explorer (Metric x Dimension)", "Date Range Picker"],
    controlsAndButtons: ["AI Research Analyst", "Run Insight", "Change Metric/Dimension"],
    visualActions: [],
    visualFields: [],
    workflows: ["Query live store metrics via run_insight / explore_analytics tools and present clear action plans."],
    safetyNote: DEFAULT_SAFETY
  },
  "/staff": {
    path: "/staff",
    titleEn: "Staff & Master Security",
    titleBn: "স্টাফ ও সিকিউরিটি",
    summary: "Role-based staff accounts, granular permissions, Telegram 2FA status, audit logs, and active session management.",
    tabsAndSections: ["Staff List", "Audit Logs", "Master Security & Active Sessions"],
    controlsAndButtons: ["Add Staff", "Edit Permissions", "Revoke Session", "Logout All Devices"],
    visualActions: [],
    visualFields: [],
    workflows: ["Explain permissions and security state strictly in read-only mode (no automated staff/security edits)."],
    safetyNote: "READ-ONLY for AI — never modify staff accounts, passwords, PINs, or sessions."
  },
  "/tracking": {
    path: "/tracking",
    titleEn: "Tracking & Pixels",
    titleBn: "ট্র্যাকিং",
    summary: "Meta Pixel, Conversions API, GA4, and TikTok event tracking configuration.",
    tabsAndSections: ["Pixel Setup", "Event Verification"],
    controlsAndButtons: ["Read-only guidance"],
    visualActions: [],
    visualFields: [],
    workflows: ["Guide verifying ViewContent, AddToCart, InitiateCheckout, and Purchase events."],
    safetyNote: "READ-ONLY for AI — advise admin cleanly without modifying tracking tokens."
  },
  "/theme": {
    path: "/theme",
    titleEn: "Theme & Storefront",
    titleBn: "থিম",
    summary: "Storefront colors, template version preview, layout options, and brand palette customization.",
    tabsAndSections: ["Color Palette", "Template Preview", "Layout Controls"],
    controlsAndButtons: ["Read-only guidance"],
    visualActions: [],
    visualFields: [],
    workflows: ["Suggest cohesive color pairings and contrast improvements."],
    safetyNote: DEFAULT_SAFETY
  },
  "/settings": {
    path: "/settings",
    titleEn: "Settings",
    titleBn: "সেটিংস",
    summary: "Complete 8-tab global store configuration. AI masters HOW EVERY tab works, can EDIT ONLY Google & SEO, Pickup & Stock, and AI Brain SOP rules (via Approve card), while Telegram bots and all other tabs are strictly EXPLAIN-ONLY / READ-ONLY.",
    tabsAndSections: [
      "1. Store (store) [EXPLAIN-ONLY]: Store Name, Logo, Favicon, Footer text shown on header/footer/invoices.",
      "2. Contact & social (social) [EXPLAIN-ONLY]: WhatsApp number, Contact Email, Facebook, Instagram, YouTube, TikTok, and Floating Support Dock toggles (WhatsApp/Telegram/Direct Call/IMO/AI).",
      "3. Messaging apps (messaging) [EXPLAIN-ONLY]: 'Order via Message' buttons on Product Pages (WhatsApp, Telegram, Messenger, Viber, Signal, IMO, LINE, WeChat, etc.).",
      "4. Google & SEO (seo) [AI-EDITABLE via Approve]: SEO Title, Meta Description (aim 120–160 chars), comma-separated Keywords (inherited by products), OG Share Image, live Google Preview, Canonical Site URL, GSC Verification Code, and downloadable XML sitemap.xml.",
      "5. Payments & Crypto (payments) [EXPLAIN-ONLY]: Cash on Delivery (COD), fun promise checkboxes, WhatsApp direct order, Advance amount (0 / -1 = delivery charge / fixed BDT), manual bKash/Nagad/Binance UID, Custom Payment Methods, online payment gateway (v1/v2), Crypto/Binance Pay auto-verification & multi-network QR wallets.",
      "6. Pickup & stock (orders) [AI-EDITABLE via Approve]: Allow Store Pickup toggle, Shop Address, Google Maps link, and Low-Stock Alert threshold.",
      "7. Telegram bots (notify) [EXPLAIN-ONLY]: Main Order Bot Token & multiple Chat IDs (comma/chip list for team alerts), separate Draft/Abandoned Order Bot & Chat ID, and Store Pickup Bot & Chat ID. Used for instant phone alerts — test button sends a live Markdown check message.",
      "8. AI & integrations (integrations) [EXPLAIN-ONLY except AI Brain rules]: Dual Live AI handshake test (Gemini 3.8 Live + Gemini 4 Live), Review ImgBB key, and AI Brain SOP / Learned Rules / Templates."
    ],
    controlsAndButtons: [
      "Switch Tab (data-ai-action='open_settings_tab' with payload_json '{\"tab\":\"seo\"}' | '{\"tab\":\"orders\"}' | any tab to explain)",
      "Read editable SEO & Pickup/Stock values (get_editable_settings)",
      "Update Google & SEO (propose_update_seo_settings — Approve card)",
      "Update Pickup & Stock (propose_update_pickup_stock_settings — Approve card)",
      "Teach AI SOP Rule (propose_teach_ai_rule — Approve card)",
      "Save changes button (manual save by admin after reviewing)"
    ],
    visualActions: ["open_settings_tab"],
    visualFields: ["seo_title", "seo_desc", "seo_keywords", "seo_canonical", "seo_gsc", "pickup_address", "pickup_map", "low_stock_limit"],
    workflows: [
      "GOOGLE & SEO (AI-EDITABLE): Call get_editable_settings(), optionally switch to tab 'seo' via ui_click_action('open_settings_tab', '{\"tab\":\"seo\"}'), type suggestions live into seo_title/seo_desc/seo_keywords/seo_canonical/seo_gsc, and call propose_update_seo_settings(...) so admin clicks Approve to save.",
      "PICKUP & STOCK (AI-EDITABLE): Call get_editable_settings(), optionally switch to tab 'orders' via ui_click_action('open_settings_tab', '{\"tab\":\"orders\"}'), type values live into pickup_address/pickup_map/low_stock_limit, and call propose_update_pickup_stock_settings(...) so admin clicks Approve to save.",
      "TELEGRAM BOTS & ALL OTHER TABS (EXPLAIN-ONLY): Explain step-by-step how Telegram Bot Token + Chat IDs (Main Order, Draft/Abandoned, Pickup) work, how Floating Support Dock/Messaging Apps/Payments/Crypto/Store Identity work, and switch tabs if helpful to show the admin — NEVER claim you can edit Telegram tokens, payments, API keys, or store identity, and politely decline any edit request on those tabs."
    ],
    safetyNote: "AI may edit ONLY Google & SEO (propose_update_seo_settings), Pickup & Stock (propose_update_pickup_stock_settings), and AI Brain rules (propose_teach_ai_rule) via manual Approve card. Telegram bots, Store identity, Contact/Social, Messaging apps, Payments/Crypto, and API keys are strictly EXPLAIN-ONLY / READ-ONLY."
  }
};

function normalizePageKey(rawPath: string): string {
  const s = String(rawPath || "").trim().toLowerCase().replace(/^#?\/+/, "").split("?")[0].replace(/\/+$/, "");
  if (!s) return "/dashboard";
  if (s.includes("promo") || s.includes("coupon") || s.includes("repeat")) return "/promos";
  if (s.includes("product")) return "/products";
  if (s.includes("order")) return "/orders";
  if (s.includes("categor")) return "/categories";
  if (s.includes("brand")) return "/brands";
  if (s.includes("customer")) return "/customers";
  if (s.includes("video")) return "/video-reviews";
  if (s.includes("review")) return "/reviews";
  if (s.includes("banner")) return "/banners";
  if (s.includes("section")) return "/sections";
  if (s.includes("deliver") || s.includes("zone")) return "/delivery";
  if (s.includes("addon")) return "/addons";
  if (s.includes("insight") || s.includes("analytic") || s.includes("lab")) return "/insights";
  if (s.includes("staff") || s.includes("security")) return "/staff";
  if (s.includes("track") || s.includes("pixel")) return "/tracking";
  if (s.includes("theme")) return "/theme";
  if (s.includes("setting")) return "/settings";
  return "/dashboard";
}

export function getPageMasterBlueprint(path: string): PageMasterBlueprint {
  const key = normalizePageKey(path);
  return PAGE_MASTER_BLUEPRINTS[key] || PAGE_MASTER_BLUEPRINTS["/dashboard"];
}

export function consultPageMaster(pageOrPath: string, question?: string) {
  const bp = getPageMasterBlueprint(pageOrPath);
  const q = String(question || "").trim();
  return {
    ok: true,
    source: "local_page_master",
    page: bp.path,
    title: `${bp.titleEn} (${bp.titleBn})`,
    question: q || undefined,
    summary: bp.summary,
    tabs_and_sections: bp.tabsAndSections,
    controls_and_buttons: bp.controlsAndButtons,
    visual_actions: bp.visualActions,
    visual_fields: bp.visualFields,
    workflows: bp.workflows,
    safety_note: bp.safetyNote
  };
}
