// Alice: storefront. Serves product pages and the cart, issues the customer's Eve token.
const http = require("node:http");
const crypto = require("node:crypto");

const BOB = process.env.BACKEND_BOB_URL ?? "http://bob-api:8080";
const EVE_PUBLIC_URL = process.env.EVE_PUBLIC_URL ?? "http://localhost:9104";
const BOB_API_PUBLIC_URL = process.env.BOB_API_PUBLIC_URL ?? "http://localhost:9103";
const SKU = "TESTPRODUCT-1111";

const bob = async (path, body) => {
  const res = await fetch(BOB + path, body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return res.json();
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const cookies = (req) => Object.fromEntries((req.headers.cookie ?? "").split("; ").filter(Boolean).map((c) => c.split(/=(.*)/s).slice(0, 2)));

// Fakes the Bridgekeeper login: one customer per browser, token readable by page JS.
const session = (req, res) => {
  const existing = cookies(req).eve_access;
  if (existing) {
    const token = JSON.parse(decodeURIComponent(existing)).user.access_token;
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url")).customerId;
  }
  const customerId = String(1000000 + crypto.randomInt(9000000));
  const token = [b64({ typ: "JWT", alg: "none" }), b64({ iss: "bridgekeeper", customerId }), "demo"].join(".");
  res.setHeader("set-cookie", [
    `eve_access=${encodeURIComponent(JSON.stringify({ user: { access_token: token, token_type: "Bearer" } }))}; Path=/; SameSite=Lax`,
    `PHPSESSID=${crypto.randomUUID()}; Path=/; HttpOnly; SameSite=Lax`,
  ]);
  return customerId;
};

const html = (res, body) => {
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(body);
};
const json = (res, body) => {
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
};

const css = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 "Helvetica Neue",Helvetica,Arial,sans-serif;color:#222}
a{color:inherit;text-decoration:none}.wrap{max-width:1320px;margin:0 auto;padding:0 24px}
.top{background:#232323;color:#fff}.row{display:flex;align-items:center;gap:40px;height:64px;font-size:15px}
.logo{font:32px Didot,"Bodoni 72",Georgia,serif;letter-spacing:.06em;white-space:nowrap}.nav b{font-weight:600;letter-spacing:.05em}
.search{margin-left:auto;background:#fff;color:#999;padding:10px 14px;width:340px}
.avatar{background:#2b5f6b;border-radius:50%;width:34px;height:34px;display:grid;place-items:center;font-size:14px}
.bag{position:relative}.bag i{position:absolute;top:-8px;right:-10px;background:#e2463d;border-radius:50%;font:11px/18px sans-serif;width:18px;text-align:center}
.banner{background:#f4f4f4;text-align:center;font-weight:600;font-size:14px;padding:14px;letter-spacing:.03em}
.crumbs{font-size:13px;color:#999;letter-spacing:.08em;margin:24px 0 16px}.crumbs b{color:#222;font-weight:400}
.pdp{display:grid;grid-template-columns:2fr 1fr;gap:40px}.gallery{display:grid;grid-template-columns:1fr 1fr;gap:10px}.gallery img{width:100%}.gallery img+img{transform:scaleX(-1)}
.brand{font-size:20px;font-weight:600;color:#555}h1{font-size:24px;margin:16px 0 8px}.price{font-size:26px}
.size{border:1px solid #ccc;padding:14px 20px;margin:32px 0 20px}#msg{color:#2a8a4a;margin-top:12px}
.btn{background:#42abc8;color:#fff;border:0;width:100%;padding:20px;font-weight:700;letter-spacing:.05em;font-size:15px;cursor:pointer}`;

const bagIcon = '<svg width="24" height="28" viewBox="0 0 24 28" fill="none" stroke="#fff" stroke-width="2"><path d="M2 8h20v18H2z"/><path d="M7 8V6a5 5 0 0 1 10 0v2"/></svg>';

const productPage = async (customerId) => {
  const [product, cart] = await Promise.all([bob(`/v1/products/${SKU}`), bob(`/v1/carts/${customerId}`)]);
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  const img = `<img src="${BOB_API_PUBLIC_URL}${product.image}" alt="${product.name}">`;
  return `<!doctype html><title>${product.name} by ${product.brand} | THE ICONIC</title><style>${css}</style>
<header class="top"><div class="wrap">
  <div class="row nav"><a class="logo" href="/">THE ICONIC</a><b>WOMEN</b><b>MEN</b><b>KIDS</b><b>SPORT</b><b>BEAUTY</b><b>HOME</b>
    <span class="search">Search for products, brands, or ...</span><span class="avatar" id="hi"></span>
    <a class="bag" href="/checkout/">${bagIcon}<i id="bag">${count}</i></a></div>
  <div class="row"><span>CHRISTMAS</span><span>NEW IN</span><span>BRANDS</span><span>CLOTHING</span><span>SHOES</span><span>ACCESSORIES</span><span>SALE</span></div>
</div></header>
<div class="banner">DEVBOX DEMO: TEST PRODUCTS ONLY — NO REAL ORDERS</div>
<main class="wrap"><div class="crumbs"><b>MEN</b> / SHOES / ${product.brand.toUpperCase()}</div>
<div class="pdp"><div class="gallery">${img}${img}</div><div>
  <div class="brand">${product.brand} ›</div><h1>${product.name}</h1><div class="price">$${product.price.toFixed(2)}</div>
  <div class="size">International One Size</div><button class="btn" id="add">ADD TO BAG</button><div id="msg"></div>
</div></div></main>
<script>
const EVE = ${JSON.stringify(EVE_PUBLIC_URL)};
const token = JSON.parse(decodeURIComponent(document.cookie.match(/eve_access=([^;]+)/)[1])).user.access_token;
fetch(EVE + "/v1/customer/profile", { headers: { authorization: "Bearer " + token } })
  .then((r) => r.json()).then((p) => (document.getElementById("hi").textContent = p.first_name[0] + p.last_name[0]));
document.getElementById("add").onclick = async () => {
  const res = await fetch("/cart/addmulti/?nossl=true", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", "x-requested-with": "XMLHttpRequest" },
    body: new URLSearchParams({ skus: ${JSON.stringify(SKU)} }),
  });
  const { messages, items } = await res.json();
  document.getElementById("msg").textContent = messages[0].message;
  document.getElementById("bag").textContent = items.reduce((n, i) => n + i.quantity, 0);
};
</script>`;
};

const routes = [
  ["GET", /^\/health$/, (req, res) => json(res, { status: "ok" })],
  ["GET", /^\/$/, (req, res) => res.writeHead(302, { location: "/power-laces-self-lacing-sneaker-900000001.html" }).end()],
  ["GET", /^\/power-laces-self-lacing-sneaker-900000001\.html$/, async (req, res) => html(res, await productPage(session(req, res)))],
  ["GET", /^\/cart\/?$/, async (req, res) => json(res, await bob(`/v1/carts/${session(req, res)}`))],
  ["POST", /^\/cart\/addmulti\/?$/, async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const sku = new URLSearchParams(data).get("skus");
    const cart = await bob(`/v1/carts/${session(req, res)}/items`, { sku });
    json(res, { messages: [{ type: "success", message: `${cart.items.find((i) => i.sku === sku)?.name} added to cart` }], items: cart.items });
  }],
];

http.createServer(async (req, res) => {
  const path = new URL(req.url, "http://alice").pathname;
  for (const [method, pattern, handler] of routes) {
    if (req.method === method && pattern.test(path)) return handler(req, res);
  }
  res.writeHead(404).end("Not found");
}).listen(8080, () => console.log("alice listening on 8080"));
