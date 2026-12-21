const token = process.env.VERCEL_TOKEN;
const orgId = process.env.VERCEL_ORG_ID;
const projectId = process.env.VERCEL_PROJECT_ID;
const sha = process.env.SHA;

if (!token || !orgId || !projectId || !sha) {
  console.error("Missing VERCEL_TOKEN, VERCEL_ORG_ID, VERCEL_PROJECT_ID, or SHA.");
  process.exit(1);
}

const listUrl = `https://api.vercel.com/v6/deployments?projectId=${projectId}&teamId=${orgId}&limit=30`;

async function listDeployments() {
  const res = await fetch(listUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Vercel list failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

function matchSha(deployment) {
  const got = deployment?.meta?.githubCommitSha || "";
  return got === sha || got.startsWith(sha.slice(0, 7));
}

async function promote(url) {
  const res = await fetch(
    `https://api.vercel.com/v13/deployments/${encodeURIComponent(url.replace(/^https:\/\//, ""))}/promote?teamId=${orgId}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  // Fallback: Vercel promote-by-id if hostname promote is not accepted.
  if (res.ok) return;
  const body = await res.text();
  throw new Error(`Promote failed: ${res.status} ${body}`);
}

async function promoteById(id) {
  const res = await fetch(
    `https://api.vercel.com/v10/projects/${projectId}/promote/${id}?teamId=${orgId}`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    },
  );
  if (!res.ok) {
    throw new Error(`Promote failed: ${res.status} ${await res.text()}`);
  }
}

for (let i = 1; i <= 40; i++) {
  const data = await listDeployments();
  const matches = (data.deployments || []).filter(
    (d) => matchSha(d) && (d.state === "READY" || d.readyState === "READY"),
  );
  const production = matches.find((d) => d.target === "production");
  if (production) {
    console.log(`SHA ${sha} already on Production.`);
    process.exit(0);
  }
  const preview = matches.find((d) => d.target !== "production");
  if (preview) {
    console.log(`Promoting Preview ${preview.uid || preview.id} to Production.`);
    await promoteById(preview.uid || preview.id);
    console.log("Promote requested.");
    process.exit(0);
  }
  console.log(`try ${i}: deployment for ${sha} not READY yet`);
  await new Promise((r) => setTimeout(r, 10000));
}

console.error(`No READY deployment found for ${sha}`);
process.exit(1);
