// Names and addresses the whole site shares.
export const repo = {
  owner: "binbandit",
  name: "spice",
  branch: "main",
} as const;

export const githubUrl = `https://github.com/${repo.owner}/${repo.name}`;

/** A file or folder of the repository on GitHub. */
export const githubFileUrl = (
  repoPath: string,
  kind: "blob" | "tree" = "blob"
) => `${githubUrl}/${kind}/${repo.branch}/${repoPath}`;

/** Where the site is served from (GitHub Pages project site). Next prefixes routes and assets with it. */
export const basePath = "/spice";

export const siteOrigin = `https://${repo.owner}.github.io`;
export const siteUrl = `${siteOrigin}${basePath}`;

export const docsRoute = "/docs";

export const tagline = "State outside React, delivered the way React wants it.";
