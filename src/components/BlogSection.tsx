import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Share2,
  X,
} from 'lucide-react';
import { BRAND_STUDIO_MEDIA } from '../data/brandMedia';
import { BLOG_POSTS } from '../data/catalog';
import { playTapSound } from '../lib/sound';
import { BlogPost } from '../types/store';
import { HardwareArtwork } from './HardwareArtwork';
import { Reveal } from './Reveal';

interface BlogSectionProps {
  blogImages?: Record<string, string>;
  initialGuideId?: string | null;
  onGuideClosed?: () => void;
  onActiveGuideChange?: (post: BlogPost | null) => void;
}

const GUIDE_TOPICS = [
  'All Guides',
  'Robotics Engineering',
  'ESP32 & Arduino',
  'Lab Tutorials',
  'Power & Actuation',
  'Battery Systems',
] as const;

const FALLBACK_STUDIO_COVERS = [
  BRAND_STUDIO_MEDIA.edgeAiBoards,
  BRAND_STUDIO_MEDIA.lidarSensor,
  BRAND_STUDIO_MEDIA.roboticsArm,
];

export const BlogSection: React.FC<BlogSectionProps> = ({
  blogImages,
  initialGuideId,
  onGuideClosed,
  onActiveGuideChange,
}) => {
  const [activePost, setActivePost] = useState<BlogPost | null>(null);
  const [showAllGuides, setShowAllGuides] = useState(false);
  const [selectedTopic, setSelectedTopic] = useState<string>('All Guides');
  const [readProgress, setReadProgress] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const readerScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!initialGuideId) return;
    const match = BLOG_POSTS.find((p) => p.id === initialGuideId);
    if (match) {
      setActivePost(match);
    }
  }, [initialGuideId]);

  useEffect(() => {
    onActiveGuideChange?.(activePost);
  }, [activePost, onActiveGuideChange]);

  const openGuidePost = (post: BlogPost) => {
    playTapSound();
    setActivePost(post);
    setReadProgress(0);
    setCopiedLink(false);
    if (readerScrollRef.current) {
      readerScrollRef.current.scrollTop = 0;
    }
    if (typeof window !== 'undefined') {
      const targetPath = `/guides/${encodeURIComponent(post.id)}`;
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  };

  const closeGuideModal = () => {
    setActivePost(null);
    setReadProgress(0);
    onGuideClosed?.();
  };

  const handleCopyGuideLink = () => {
    if (!activePost || typeof window === 'undefined') return;
    playTapSound();
    const url = `${window.location.origin}/guides/${encodeURIComponent(activePost.id)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1600);
  };

  const activePostIndex = activePost
    ? BLOG_POSTS.findIndex((p) => p.id === activePost.id)
    : -1;
  const prevPost = activePostIndex > 0 ? BLOG_POSTS[activePostIndex - 1] : null;
  const nextPost =
    activePostIndex >= 0 && activePostIndex < BLOG_POSTS.length - 1
      ? BLOG_POSTS[activePostIndex + 1]
      : null;

  const filteredPosts =
    selectedTopic === 'All Guides'
      ? BLOG_POSTS
      : BLOG_POSTS.filter((p) => p.category === selectedTopic);

  const visiblePosts =
    !showAllGuides && selectedTopic === 'All Guides'
      ? filteredPosts.slice(0, 3)
      : filteredPosts;

  useEffect(() => {
    const handlePopState = () => {
      if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/guides/')) {
        setActivePost(null);
        setReadProgress(0);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!activePost) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeGuideModal();
      }
    };
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [activePost]);

  const activeCustomImg = activePost ? blogImages?.[activePost.id]?.trim() : undefined;
  const activeOrigIdx = activePost
    ? Math.max(0, BLOG_POSTS.findIndex((b) => b.id === activePost.id))
    : 0;
  const activeCoverUrl =
    activeCustomImg || FALLBACK_STUDIO_COVERS[activeOrigIdx % FALLBACK_STUDIO_COVERS.length];

  return (
    <>
      <section
        id="lab-guides"
        className="hidden md:block cv-section scroll-mt-[108px] bg-[#F4F6FA] min-[1500px]:bg-transparent min-[1500px]:pointer-events-none"
      >
        <div className="relative z-20 pointer-events-auto w-full max-w-[1440px] mx-auto bg-[#F4F6FA] min-[1500px]:border-x min-[1500px]:border-slate-200/90 px-6 lg:px-10 py-11 sm:py-13">
          <Reveal>
            <div className="flex items-end justify-between gap-4 mb-6">
              <div>
                <h2 className="font-hero text-2xl sm:text-[27px] font-extrabold text-[#071A3D] tracking-tight leading-tight">
                  Engineering Knowledge Center
                </h2>
                <p className="mt-1 text-[13px] text-[#64748B]">
                  Guides to choose the right robotics &amp; embedded hardware
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  if (showAllGuides) {
                    setShowAllGuides(false);
                    setSelectedTopic('All Guides');
                  } else {
                    setShowAllGuides(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071A3D] hover:text-[#087BFF] border-b border-[#071A3D] hover:border-[#087BFF] pb-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>{showAllGuides ? 'Show top 3' : `All posts (${BLOG_POSTS.length})`}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {showAllGuides && (
              <div className="flex flex-wrap items-center gap-1.5 mb-5">
                {GUIDE_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setSelectedTopic(topic);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer ${
                      selectedTopic === topic
                        ? 'bg-[#071A3D] text-white'
                        : 'bg-white border border-slate-200 text-[#475569] hover:text-[#071A3D] hover:border-[#071A3D]/40'
                    }`}
                  >
                    {topic}
                  </button>
                ))}
              </div>
            )}
          </Reveal>

          <div
            key={`${showAllGuides}-${selectedTopic}`}
            className="animate-tab-enter grid grid-cols-1 md:grid-cols-3 gap-5"
          >
            {visiblePosts.map((post, idx) => {
              const origIndex = Math.max(0, BLOG_POSTS.findIndex((b) => b.id === post.id));
              const customImg = blogImages?.[post.id]?.trim();
              const fallbackCover =
                FALLBACK_STUDIO_COVERS[origIndex % FALLBACK_STUDIO_COVERS.length];
              const cardImageUrl = customImg || fallbackCover;
              const guideHref = `/guides/${encodeURIComponent(post.id)}`;

              return (
                <Reveal key={post.id} delayMs={idx * 45}>
                  <article className="group bg-white rounded-xl border border-slate-200/85 overflow-hidden shadow-[0_2px_12px_-6px_rgba(7,26,61,0.08)] hover:border-slate-300 hover:shadow-[0_14px_30px_-14px_rgba(7,26,61,0.16)] transition-all duration-200 flex flex-col h-full">
                    <a
                      href={guideHref}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)
                          return;
                        e.preventDefault();
                        openGuidePost(post);
                      }}
                      className="flex flex-col flex-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087BFF]"
                    >
                      <div className="aspect-[16/10] w-full bg-slate-100 overflow-hidden">
                        {customImg ? (
                          <img
                            src={customImg}
                            alt={post.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <img
                            src={cardImageUrl}
                            alt={post.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-[1.03]"
                          />
                        )}
                      </div>

                      <div className="p-4 sm:p-5 flex flex-col flex-1">
                        <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#64748B] mb-1.5">
                          <span>{post.date}</span>
                          <span aria-hidden="true" className="mx-1.5">
                            ·
                          </span>
                          <span>{post.readTime}</span>
                        </div>

                        <h3 className="font-hero text-[15px] sm:text-base font-extrabold text-[#071A3D] group-hover:text-[#087BFF] leading-[1.32] line-clamp-2 transition-colors">
                          {post.title}
                        </h3>

                        <p className="mt-2 text-xs text-[#64748B] leading-relaxed line-clamp-2">
                          {post.excerpt}
                        </p>
                      </div>
                    </a>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Clean Editorial Article Reader View (Portaled to document.body so parent wrappers never block clicks/scroll) */}
      {activePost &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={readerScrollRef}
            onScroll={(e) => {
              const el = e.currentTarget;
              const max = Math.max(1, el.scrollHeight - el.clientHeight);
              setReadProgress(Math.min(1, Math.max(0, el.scrollTop / max)));
            }}
            role="dialog"
            aria-modal="true"
            aria-label={activePost.title}
            className="animate-fade-in fixed inset-0 z-[70] pointer-events-auto bg-[#F8FAFC] overflow-y-auto overscroll-contain"
          >
          {/* Sticky Slim Editorial Top Navigation */}
          <div className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/90">
            <div className="h-[2.5px] w-full bg-slate-100 overflow-hidden">
              <div
                className="h-full w-full origin-left bg-[#087BFF] transition-transform duration-150"
                style={{ transform: `scaleX(${Math.max(0.04, readProgress)})` }}
              />
            </div>

            <div className="max-w-[780px] mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => {
                  playTapSound();
                  closeGuideModal();
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#071A3D] hover:text-[#087BFF] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>All guides</span>
              </button>

              <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] text-[#64748B] uppercase tracking-wider">
                <span className="text-[#087BFF] font-bold">{activePost.category}</span>
                <span aria-hidden="true">·</span>
                <span>{activePost.date}</span>
                <span aria-hidden="true">·</span>
                <span>{activePost.readTime}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyGuideLink}
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-[#F8FAFC] hover:bg-[#EFF6FF] border border-slate-200 text-xs font-semibold text-[#071A3D] transition-colors cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-[#087BFF]" />
                  )}
                  <span>{copiedLink ? 'Copied' : 'Share'}</span>
                </button>
                <button
                  type="button"
                  onClick={closeGuideModal}
                  aria-label="Close guide reader"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-600 hover:text-[#071A3D] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Centered Editorial Article Body */}
          <article className="max-w-[760px] mx-auto px-5 sm:px-8 py-8 sm:py-12 space-y-8">
            <header className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <span className="text-[#087BFF]">{activePost.category}</span>
                <span aria-hidden="true">·</span>
                <span>{activePost.date}</span>
                <span aria-hidden="true">·</span>
                <span>{activePost.readTime}</span>
              </div>

              <h1 className="font-hero text-2xl sm:text-[34px] font-extrabold text-[#071A3D] leading-[1.18] tracking-tight [text-wrap:balance]">
                {activePost.title}
              </h1>

              <p className="text-sm text-[#475569] leading-relaxed">{activePost.excerpt}</p>

              <p className="text-xs font-semibold text-[#64748B]">By {activePost.author}</p>
            </header>

            {/* Clean Editorial 16:9 Cover */}
            <div className="rounded-xl overflow-hidden border border-slate-200/90 bg-white aspect-[16/9]">
              {activeCustomImg ? (
                <HardwareArtwork
                  kind={activePost.artwork}
                  imageUrl={activeCustomImg}
                  alt={activePost.title}
                  fit="contain"
                  className="w-full h-full p-2"
                />
              ) : (
                <img
                  src={activeCoverUrl}
                  alt={activePost.title}
                  className="w-full h-full object-cover object-center"
                />
              )}
            </div>

            {/* Structured Sections (Clean Headings, Paragraphs & Numbered Takeaways) */}
            {activePost.sections && activePost.sections.length > 0 ? (
              <div className="space-y-9">
                {activePost.sections.map((section) => (
                  <section key={section.heading} className="space-y-3.5">
                    <h2 className="font-hero text-xl sm:text-[23px] font-extrabold text-[#071A3D] tracking-tight leading-snug">
                      {section.heading}
                    </h2>

                    {section.paragraphs?.map((para, pIdx) => (
                      <p
                        key={pIdx}
                        className="text-[15px] sm:text-[15.5px] text-[#334155] leading-[1.78]"
                      >
                        {para}
                      </p>
                    ))}

                    {section.numberedPoints && section.numberedPoints.length > 0 && (
                      <ol className="space-y-3.5 pt-1">
                        {section.numberedPoints.map((pt, nIdx) => (
                          <li
                            key={nIdx}
                            className="text-[15px] sm:text-[15.5px] text-[#334155] leading-[1.75]"
                          >
                            <strong className="font-bold text-[#071A3D]">
                              {nIdx + 1}. {pt.lead}
                            </strong>{' '}
                            <span>{pt.body}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>
                ))}
              </div>
            ) : (
              <div className="space-y-4">
                {activePost.content.map((para, idx) => (
                  <p
                    key={idx}
                    className="text-[15px] sm:text-[15.5px] text-[#334155] leading-[1.78]"
                  >
                    {para}
                  </p>
                ))}
              </div>
            )}

            {/* Minimalist Editorial Comparison Table */}
            {activePost.comparisonTable && (
              <section className="space-y-4 pt-2">
                <h2 className="font-hero text-xl sm:text-[23px] font-extrabold text-[#071A3D] tracking-tight leading-snug">
                  {activePost.comparisonTable.title}
                </h2>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-[13.5px]">
                    <thead>
                      <tr className="border-b-2 border-[#071A3D] text-[#071A3D] font-bold">
                        {activePost.comparisonTable.columns.map((col) => (
                          <th key={col} className="py-2.5 pr-4 whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/90 text-[#334155]">
                      {activePost.comparisonTable.rows.map((row, rIdx) => (
                        <tr
                          key={rIdx}
                          className={row.highlight ? 'bg-[#EFF6FF]/65 font-semibold text-[#071A3D]' : ''}
                        >
                          {row.cells.map((cell, cIdx) => (
                            <td
                              key={cIdx}
                              className={`py-3 pr-4 align-top leading-snug ${
                                row.highlight && cIdx === 1
                                  ? 'text-[#087BFF] font-bold'
                                  : row.highlight && cIdx === 0
                                  ? 'font-extrabold text-[#071A3D]'
                                  : ''
                              }`}
                            >
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {activePost.comparisonTable.caption && (
                  <p className="text-xs text-[#64748B] leading-relaxed">
                    {activePost.comparisonTable.caption}
                  </p>
                )}
              </section>
            )}

            {/* Pre-Buy Checklist Subsections */}
            {activePost.checklist && (
              <section className="space-y-5 pt-2">
                <h2 className="font-hero text-xl sm:text-[23px] font-extrabold text-[#071A3D] tracking-tight leading-snug">
                  {activePost.checklist.title}
                </h2>

                <div className="space-y-4">
                  {activePost.checklist.items.map((item) => (
                    <div key={item.subtitle} className="space-y-1.5">
                      <h3 className="font-hero text-[15.5px] font-bold text-[#071A3D]">
                        {item.subtitle}
                      </h3>
                      <p className="text-[15px] text-[#334155] leading-[1.75]">{item.detail}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Clean Prev / Next Footer Navigation */}
            {(prevPost || nextPost) && (
              <footer className="pt-8 mt-8 border-t border-slate-200 flex items-center justify-between gap-4">
                {prevPost ? (
                  <button
                    type="button"
                    onClick={() => openGuidePost(prevPost)}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#071A3D] hover:text-[#087BFF] transition-colors truncate max-w-[46%] cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4 shrink-0" />
                    <span className="truncate">{prevPost.title}</span>
                  </button>
                ) : (
                  <span />
                )}

                {nextPost && (
                  <button
                    type="button"
                    onClick={() => openGuidePost(nextPost)}
                    className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-[#087BFF] hover:text-[#0057E7] transition-colors truncate max-w-[46%] ml-auto cursor-pointer"
                  >
                    <span className="truncate">{nextPost.title}</span>
                    <ChevronRight className="w-4 h-4 shrink-0" />
                  </button>
                )}
              </footer>
            )}
          </article>
        </div>,
          document.body
        )}
    </>
  );
};
