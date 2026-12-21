const token = (process.env.VERCEL_TOKEN || "").trim();
const orgId = (process.env.VERCEL_ORG_ID || "").trim();
const projectId = (process.env.VERCEL_PROJECT_ID || "").trim();
const sha = (process.env.SHA || "").trim();
const ghToken = (process.env.GITHUB_TOKEN || "").trim();
const repo = (process.env.GITHUB_REPOSITORY || "").trim();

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
    const err = new Error(`Vercel list failed: ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function matchSha(deployment) {
  const got = deployment?.meta?.githubCommitSha || "";
  return got === sha || got.startsWith(sha.slice(0, 7));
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

async function githubProductionReady() {
  if (!ghToken || !repo) return false;
  const headers = {
    Authorization: `Bearer ${ghToken}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const listRes = await fetch(
    `https://api.github.com/repos/${repo}/deployments?sha=${sha}&environment=Production&per_page=5`,
    { headers },
  );
  if (!listRes.ok) {
    console.log(`GitHub deployments lookup failed: ${listRes.status}`);
    return false;
  }
  const deployments = await listRes.json();
  for (const deployment of deployments) {
    const statusRes = await fetch(deployment.statuses_url, { headers });
    if (!statusRes.ok) continue;
    const statuses = await statusRes.json();
    if (statuses[0]?.state === "success") return true;
  }
  return false;
}

for (let i = 1; i <= 40; i++) {
  try {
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
  } catch (err) {
    console.log(`try ${i}: ${err.message}`);
    if (err.status === 401 || err.status === 403) {
      if (await githubProductionReady()) {
        console.log(`SHA ${sha} is on Production according to GitHub. Vercel token cannot list deployments.`);
        process.exit(0);
      }
      if (i === 40) break;
    } else if (i === 40) {
      throw err;
    }
  }
  if (await githubProductionReady()) {
    console.log(`SHA ${sha} already on Production.`);
    process.exit(0);
  }
  await new Promise((r) => setTimeout(r, 10000));
}

if (await githubProductionReady()) {
  console.log(`SHA ${sha} already on Production.`);
  process.exit(0);
}

console.error(`No READY Production deployment found for ${sha}`);
process.exit(1);
