import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, BarChart3, Search } from 'lucide-react';
import type { CommunityPoll, RecruitmentConfig } from '../../types';
import { PollCard } from '../PollCard';
import type { PublicPage } from '../SiteLayout';

interface PollsPageProps {
  config: RecruitmentConfig;
  polls: CommunityPoll[];
  userVotes: Record<string, string>;
  onVote: (pollId: string, optionId: string) => Promise<void>;
  onNavigate: (page: PublicPage) => void;
  focusedPollKey?: string | null;
  onClearFocus?: () => void;
}

type PollFilterTab = 'all' | 'active' | 'closed';

export const PollsPage: React.FC<PollsPageProps> = ({
  config,
  polls,
  userVotes,
  onVote,
  onNavigate,
  focusedPollKey = null,
  onClearFocus,
}) => {
  const [filterTab, setFilterTab] = useState<PollFilterTab>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const normalizedFocusKey = (focusedPollKey || '').trim().toLowerCase();
  const focusedPoll = useMemo(() => {
    if (!normalizedFocusKey) return null;
    return (
      polls.find(
        (p) =>
          (p.customSlug && p.customSlug.toLowerCase() === normalizedFocusKey) ||
          p.id.toLowerCase() === normalizedFocusKey
      ) || null
    );
  }, [polls, normalizedFocusKey]);

  const counts = useMemo(() => {
    let active = 0;
    let closed = 0;
    let totalVotes = 0;
    for (const p of polls) {
      const expired = Boolean(p.closesAt && p.closesAt.getTime() <= nowMs);
      if (p.status === 'active' && !expired && !p.archived) active += 1;
      else closed += 1;
      totalVotes += p.totalVotes;
    }
    return { all: polls.length, active, closed, totalVotes };
  }, [polls, nowMs]);

  const filteredPolls = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return polls.filter((poll) => {
      if (focusedPoll && poll.id === focusedPoll.id) return false;
      const expired = Boolean(poll.closesAt && poll.closesAt.getTime() <= nowMs);
      const effectiveActive = poll.status === 'active' && !expired && !poll.archived;
      if (filterTab === 'active' && !effectiveActive) return false;
      if (filterTab === 'closed' && effectiveActive) return false;
      if (!q) return true;
      return (
        poll.question.toLowerCase().includes(q) ||
        poll.description.toLowerCase().includes(q) ||
        poll.category.toLowerCase().includes(q) ||
        (poll.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        poll.options.some((opt) => opt.label.toLowerCase().includes(q))
      );
    });
  }, [polls, filterTab, searchTerm, focusedPoll, nowMs]);

  return (
    <div className="pb-16 sm:pb-24">
      {/* HERO BAND */}
      <section className="site-hero-band text-white py-12 sm:py-16">
        <div className="site-container space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] site-on-dark-accent">
                {config.channelName} · Community Voice
              </p>
              <h1 className="font-poster text-[clamp(2.5rem,5.5vw,4.5rem)] font-extrabold uppercase leading-[0.9] text-white">
                {config.siteCustomization.pollsSectionTitle?.trim() || 'COMMUNITY POLLS'}
              </h1>
              <p className="text-sm sm:text-base site-on-dark-text opacity-90 leading-relaxed">
                Shape upcoming seasons, weekend events, server features, and community decisions with live animated polls.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs font-extrabold uppercase tracking-wider site-on-dark-text">
              <span className="font-mono tabular-nums">
                {counts.active} Live {counts.active === 1 ? 'Poll' : 'Polls'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{counts.closed} Closed</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {counts.totalVotes.toLocaleString()} Total Votes
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="site-container mt-8 space-y-6">
        {/* FOCUSED DIRECT LINK POLL */}
        {normalizedFocusKey && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => onClearFocus?.()}
                className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white site-shadow-card text-xs font-extrabold uppercase tracking-wider site-ink-text hover:opacity-85 transition-opacity"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                View All Polls
              </button>
              <span className="text-xs font-mono font-bold site-ink-muted">
                /polls/{normalizedFocusKey}
              </span>
            </div>

            {focusedPoll ? (
              <motion.div
                key={focusedPoll.id}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="max-w-2xl mx-auto"
              >
                <PollCard
                  poll={focusedPoll}
                  userVoteOptionId={userVotes[focusedPoll.id] || null}
                  onVote={onVote}
                />
              </motion.div>
            ) : (
              <div className="bg-white rounded-3xl p-8 site-shadow-card text-center max-w-2xl mx-auto space-y-2">
                <BarChart3 className="w-8 h-8 mx-auto site-accent-text" />
                <h2 className="font-poster text-2xl font-extrabold uppercase site-ink-text">
                  Poll Link Not Found
                </h2>
                <p className="text-sm site-ink-muted">
                  This custom poll link may have been removed or unpublished. Browse all live polls below.
                </p>
              </div>
            )}
          </div>
        )}

        {/* FILTER BAR */}
        {(!normalizedFocusKey || filteredPolls.length > 0) && (
          <div className="bg-white rounded-3xl p-4 sm:p-5 site-shadow-card flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['all', `All (${counts.all})`],
                  ['active', `Live (${counts.active})`],
                  ['closed', `Closed (${counts.closed})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterTab(key)}
                  className={`cursor-pointer px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                    filterTab === key
                      ? 'site-header-bg text-white'
                      : 'site-page-bg site-ink-text hover:site-surface-bg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 md:w-64">
                <Search className="w-4 h-4 site-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search polls..."
                  className="w-full rounded-full border site-ink-soft-border site-page-bg pl-9 pr-4 py-2 text-xs font-semibold site-ink-text focus:outline-none focus:ring-2 site-ink-ring"
                />
              </div>
            </div>
          </div>
        )}

        {/* POLLS GRID OR EMPTY STATE */}
        {filteredPolls.length === 0 ? (
          !focusedPoll && (
            <div className="bg-white rounded-3xl p-10 sm:p-14 site-shadow-card text-center max-w-2xl mx-auto space-y-3">
              <BarChart3 className="w-10 h-10 mx-auto site-accent-text" />
              <h2 className="font-poster text-3xl font-extrabold uppercase site-ink-text">
                {polls.length === 0 ? 'No Community Polls Published Yet' : 'No Matching Polls Found'}
              </h2>
              <p className="text-sm site-ink-muted leading-relaxed">
                {polls.length === 0
                  ? 'Community polls created in the Admin Panel Poll Studio appear here automatically in real time.'
                  : 'Try switching filters or clearing your search term.'}
              </p>
              <div className="pt-2 flex flex-wrap justify-center gap-3">
                {searchTerm || filterTab !== 'all' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm('');
                      setFilterTab('all');
                    }}
                    className="cursor-pointer px-5 py-2.5 rounded-full site-deep-btn text-xs font-extrabold uppercase tracking-wider"
                  >
                    Show All Polls
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('home')}
                    className="cursor-pointer px-5 py-2.5 rounded-full site-deep-btn text-xs font-extrabold uppercase tracking-wider"
                  >
                    Back to Home
                  </button>
                )}
              </div>
            </div>
          )
        ) : (
          <div
            className={`grid gap-6 ${
              filteredPolls.length === 1
                ? 'grid-cols-1 max-w-2xl mx-auto'
                : 'grid-cols-1 lg:grid-cols-2'
            }`}
          >
            {filteredPolls.map((poll, idx) => (
              <motion.div
                key={poll.id}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.1 }}
                transition={{ duration: 0.35, delay: Math.min(idx * 0.06, 0.24) }}
              >
                <PollCard
                  poll={poll}
                  userVoteOptionId={userVotes[poll.id] || null}
                  onVote={onVote}
                />
              </motion.div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
