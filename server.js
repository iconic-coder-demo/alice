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

const productPage = async (customerId) => {
  const [product, cart] = await Promise.all([bob(`/v1/products/${SKU}`), bob(`/v1/carts/${customerId}`)]);
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  return `<!doctype html><title>${product.name} by ${product.brand} | THE ICONIC</title>
<body style="font-family:sans-serif;max-width:640px;margin:2rem auto">
<header style="display:flex;justify-content:space-between"><b>THE ICONIC (demo)</b><span id="hi"></span><a href="/checkout/">Bag (<span id="bag">${count}</span>)</a></header>
<img src="${BOB_API_PUBLIC_URL}${product.image}" alt="${product.name}" width="240">
<h1>${product.name}</h1><p>${product.brand} · $${product.price.toFixed(2)}</p>
<button id="add">ADD TO BAG</button> <span id="msg"></span>
<script>
const EVE = ${JSON.stringify(EVE_PUBLIC_URL)};
const token = JSON.parse(decodeURIComponent(document.cookie.match(/eve_access=([^;]+)/)[1])).user.access_token;
fetch(EVE + "/v1/customer/profile", { headers: { authorization: "Bearer " + token } })
  .then((r) => r.json()).then((p) => (document.getElementById("hi").textContent = "Hi " + p.first_name));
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
  ["GET", /^\/$/, (req, res) => res.writeHead(302, { location: "/test-product-1-900000001.html" }).end()],
  ["GET", /^\/test-product-1-900000001\.html$/, async (req, res) => html(res, await productPage(session(req, res)))],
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
