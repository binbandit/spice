import Link from "next/link";
import type { ReactNode } from "react";

import { BrandLink } from "@/components/home/brand-link";
import { GitHubIcon } from "@/components/home/icons";
import { SiteNav } from "@/components/home/site-nav";
import { githubUrl, tagline } from "@/lib/shared";

const Layout = ({ children }: { readonly children: ReactNode }) => (
  <div className="home">
    <SiteNav />
    {children}
    <footer className="home-container">
      <div className="site-footer">
        <div className="footer-top">
          <div>
            <BrandLink size="footer" />
            <p className="footer-tagline">{tagline}</p>
          </div>
          <div className="footer-right">
            <div className="footer-links">
              <Link className="nav-link" href="/docs">
                Docs
              </Link>
              <a
                className="nav-link"
                href={githubUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                GitHub
              </a>
            </div>
            <a
              aria-label="GitHub"
              className="footer-github"
              href={githubUrl}
              rel="noopener noreferrer"
              target="_blank"
            >
              <GitHubIcon />
            </a>
          </div>
        </div>
        <div className="footer-bottom">Built for large React 19 apps.</div>
      </div>
    </footer>
  </div>
);

export default Layout;
