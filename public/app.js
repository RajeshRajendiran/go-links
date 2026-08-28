// Plain browser JS on purpose: the UI is a thin layer over the API, and a
// build step for ~100 lines of script isn't worth it in a 60-minute budget.
// (Server-side is TypeScript; see README "Tradeoffs".)

const form = document.getElementById("create-form");
const slugInput = document.getElementById("slug");
const urlInput = document.getElementById("url");
const descInput = document.getElementById("description");
const formStatus = document.getElementById("form-status");
const listStatus = document.getElementById("list-status");
const tbody = document.querySelector("#links tbody");
const table = document.getElementById("links");
const empty = document.getElementById("empty");
const search = document.getElementById("search");

const fieldError = (name) => document.getElementById(`${name}-error`);

function setStatus(el, text, kind) {
  el.textContent = text;
  el.className = `status${kind ? " " + kind : ""}`;
}

function clearFieldErrors() {
  for (const name of ["slug", "url"]) {
    fieldError(name).textContent = "";
    document.getElementById(name).removeAttribute("aria-invalid");
  }
}

function showFieldErrors(details) {
  let first = null;
  for (const [name, messages] of Object.entries(details ?? {})) {
    const el = fieldError(name);
    const input = document.getElementById(name);
    if (el && input && messages?.length) {
      el.textContent = messages[0];
      input.setAttribute("aria-invalid", "true");
      first ??= input;
    }
  }
  first?.focus();
}

async function api(path, init) {
  const res = await fetch(path, { headers: { "content-type": "application/json" }, ...init });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(body?.error?.message ?? `Request failed (${res.status})`);
    err.code = body?.error?.code;
    err.details = body?.error?.details;
    err.requestId = body?.requestId ?? res.headers.get("x-request-id");
    throw err;
  }
  return body;
}

function render(links) {
  tbody.replaceChildren();
  const q = search.value.trim();
  if (links.length === 0) {
    table.hidden = true;
    empty.hidden = false;
    empty.textContent = q ? `No shortcuts match "${q}".` : "No shortcuts yet. Create the first one above.";
    return;
  }
  table.hidden = false;
  empty.hidden = true;
  for (const link of links) {
    const tr = document.createElement("tr");

    const name = document.createElement("td");
    const a = document.createElement("a");
    a.className = "slug";
    a.href = `/${link.slug}`;
    a.textContent = `go/${link.slug}`;
    name.append(a);

    const target = document.createElement("td");
    target.className = "target";
    const t = document.createElement("a");
    t.className = "target";
    t.href = link.url;
    t.textContent = link.url;
    t.rel = "noopener";
    target.append(t);
    if (link.description) {
      const d = document.createElement("span");
      d.className = "desc";
      d.textContent = link.description;
      target.append(d);
    }

    const hits = document.createElement("td");
    hits.className = "num";
    hits.textContent = String(link.hits);

    const actions = document.createElement("td");
    const del = document.createElement("button");
    del.type = "button";
    del.className = "button subtle";
    del.textContent = "Delete";
    del.setAttribute("aria-label", `Delete go/${link.slug}`);
    del.addEventListener("click", () => remove(link.slug));
    actions.append(del);

    tr.append(name, target, hits, actions);
    tbody.append(tr);
  }
}

async function load() {
  const q = search.value.trim();
  try {
    const { links } = await api(`/api/links${q ? `?q=${encodeURIComponent(q)}` : ""}`);
    setStatus(listStatus, "");
    render(links);
  } catch (err) {
    setStatus(listStatus, `Couldn't load shortcuts: ${err.message}`, "err");
  }
}

async function remove(slug) {
  if (!confirm(`Delete go/${slug}? Anyone using it will get a "doesn't exist" page.`)) return;
  try {
    await api(`/api/links/${encodeURIComponent(slug)}`, { method: "DELETE" });
    setStatus(listStatus, `Deleted go/${slug}.`, "ok");
    await load();
  } catch (err) {
    setStatus(listStatus, `Couldn't delete go/${slug}: ${err.message}`, "err");
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearFieldErrors();
  setStatus(formStatus, "");
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const link = await api("/api/links", {
      method: "POST",
      body: JSON.stringify({
        slug: slugInput.value,
        url: urlInput.value,
        description: descInput.value || undefined,
      }),
    });
    form.reset();
    setStatus(formStatus, `Created go/${link.slug}.`, "ok");
    slugInput.focus();
    await load();
  } catch (err) {
    if (err.code === "validation_failed") {
      showFieldErrors(err.details);
    } else if (err.code === "slug_taken") {
      showFieldErrors({ slug: [err.message] });
    } else {
      setStatus(formStatus, `${err.message}${err.requestId ? ` (request ${err.requestId})` : ""}`, "err");
    }
  } finally {
    button.disabled = false;
  }
});

let searchTimer;
search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(load, 150);
});

// Arriving from the "go/foo doesn't exist" page pre-fills the name.
const preset = new URLSearchParams(location.search).get("slug");
if (preset) {
  slugInput.value = preset;
  urlInput.focus();
}

load();
