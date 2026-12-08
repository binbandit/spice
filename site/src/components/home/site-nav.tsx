"use client";
import { useSearchContext } from "fumadocs-ui/contexts/search";
import { useTheme } from "fumadocs-ui/provider/base";
import Link from "next/link";

import { BrandLink } from "@/components/home/brand-link";
import {
  GitHubIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
} from "@/components/home/icons";
import { githubUrl } from "@/lib/shared";

export const SiteNav = () => {
  const { setOpenSearch } = useSearchContext();
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <header className="home-container">
      <nav aria-label="Primary" className="site-nav">
        <BrandLink size="nav" />
        <div className="nav-center">
          <Link className="nav-link" href="/docs">
            Docs
          </Link>
          <Link className="nav-link" href="/docs/packages/core">
            Packages
          </Link>
        </div>
        <div className="nav-right">
          <button
            aria-label="Search documentation"
            className="icon-btn"
            onClick={() => setOpenSearch(true)}
            type="button"
          >
            <SearchIcon />
          </button>
          <button
            aria-label="Toggle theme"
            className="icon-btn"
            onClick={() =>
              setTheme(resolvedTheme === "light" ? "dark" : "light")
            }
            type="button"
          >
            <SunIcon className="theme-icon-sun" />
            <MoonIcon className="theme-icon-moon" />
          </button>
          <a
            aria-label="GitHub"
            className="github-icon-link"
            href={githubUrl}
            rel="noopener noreferrer"
            target="_blank"
          >
            <GitHubIcon />
          </a>
        </div>
      </nav>
    </header>
  );
};
