import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HeroesSection } from './components/HeroesSection';
import { LoadingOverlay } from './components/LoadingOverlay';
import { LoreSection } from './components/LoreSection';
import { OverviewSection } from './components/OverviewSection';
import { SectionDescriptor, SectionNav, WEBSITE_SECTIONS } from './components/SectionNav';
import { TopNav } from './components/TopNav';
import { fetchLatestReleaseTag } from './data/downloads';
import { useAssetPreloader } from './hooks/useAssetPreloader';

export const App: React.FC = () => {
  const loadState = useAssetPreloader();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [activeSection, setActiveSection] = useState<SectionDescriptor['id']>('overview');
  const [isSoundOn, setIsSoundOn] = useState(false);
  const [releaseTag, setReleaseTag] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void fetchLatestReleaseTag(undefined, controller.signal).then((tag) => {
      if (tag) setReleaseTag(tag);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root) return;

    const sectionEls = WEBSITE_SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => el !== null
    );

    if (sectionEls.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestId: SectionDescriptor['id'] | null = null;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestId = entry.target.id as SectionDescriptor['id'];
          }
        }
        if (bestId) {
          setActiveSection(bestId);
        }
      },
      {
        root,
        threshold: [0.25, 0.5, 0.75],
      }
    );

    for (const el of sectionEls) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, []);

  const scrollToSection = useCallback((id: SectionDescriptor['id']) => {
    const target = document.getElementById(id);
    if (!target) return;
    setActiveSection(id);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  return (
    <div className="zn-app-shell">
      <LoadingOverlay loadState={loadState} />

      <TopNav
        isSoundOn={isSoundOn}
        onToggleSound={() => setIsSoundOn((prev) => !prev)}
        onNavigateHome={() => scrollToSection('overview')}
      />

      <SectionNav activeSection={activeSection} onSelectSection={scrollToSection} />

      <main ref={scrollContainerRef} className="zn-scroll-container">
        <OverviewSection
          videoSrc={loadState.videoSrc}
          isSoundOn={isSoundOn}
          releaseTag={releaseTag}
          onScrollToLore={() => scrollToSection('lore')}
        />
        <LoreSection onScrollToHeroes={() => scrollToSection('heroes')} />
        <HeroesSection />
      </main>
    </div>
  );
};
