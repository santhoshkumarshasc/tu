import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Github,
  Globe,
  Instagram,
  MessageSquare,
  Pickaxe,
  ShieldCheck,
  Twitch,
  Users,
  Youtube,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  TEAM_ROLE_CATEGORIES,
  type RecruitmentConfig,
  type TeamMember,
  type TeamRoleCategory,
  type TeamSocialLink,
} from '../../types';
import { BrandLogo } from '../BrandLogo';
import type { PublicPage } from '../SiteLayout';

interface TeamPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

function getSafeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL((raw || '').trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function renderSocialIcon(link: TeamSocialLink) {
  const hint = `${link.label} ${link.url}`.toLowerCase();
  if (hint.includes('youtube') || hint.includes('youtu.be')) {
    return <Youtube className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
  }
  if (hint.includes('instagram') || hint.includes('instagr.am')) {
    return <Instagram className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
  }
  if (hint.includes('discord')) {
    return <MessageSquare className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
  }
  if (hint.includes('twitch')) {
    return <Twitch className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
  }
  if (hint.includes('github')) {
    return <Github className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
  }
  return <Globe className="w-3.5 h-3.5 site-on-dark-accent shrink-0" />;
}

const TeamMemberBanner: React.FC<{ member: TeamMember; imageSide: 'left' | 'right' }> = ({
  member,
  imageSide,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copiedIgn, setCopiedIgn] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [member.avatarUrl]);

  const initials = member.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const handleCopyIgn = async () => {
    try {
      await navigator.clipboard.writeText(member.ign);
      setCopiedIgn(true);
      window.setTimeout(() => setCopiedIgn(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const hasImage = !imgFailed && Boolean(member.avatarUrl);
  const isImageRight = imageSide === 'right';
  const align = member.imageAlign || 'bottom';
  const alignFlexClass =
    align === 'center' ? 'items-center' : align === 'top' ? 'items-start' : 'items-end';
  const alignObjectClass =
    align === 'center' ? 'object-center' : align === 'top' ? 'object-top' : 'object-bottom';
  const desktopContainerPosClass =
    align === 'bottom'
      ? 'bottom-0 h-[calc(100%+76px)] lg:h-[calc(100%+92px)]'
      : align === 'top'
        ? 'top-0 h-[calc(100%+40px)] pt-3'
        : 'inset-y-0 my-auto h-[92%]';
  const validSocialLinks = (member.socialLinks || [])
    .map((link) => {
      const safeUrl = getSafeExternalUrl(link.url);
      return safeUrl ? { ...link, url: safeUrl } : null;
    })
    .filter((link): link is TeamSocialLink => Boolean(link));

  return (
    <motion.article
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.42, ease: 'easeOut' }}
      className="group relative rounded-3xl site-header-bg text-white shadow-[0_14px_34px_rgba(0,0,0,0.16)] md:min-h-[260px] flex flex-col justify-center"
    >
      {/* Decorative glow clipped strictly inside the rounded card */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-3xl">
        <div
          className={`hero-glow-breathe absolute -bottom-16 h-64 w-64 rounded-full site-accent-soft-bg blur-3xl ${
            isImageRight ? 'right-10' : 'left-10'
          }`}
        />
      </div>

      {/* Mobile Character PNG (overflows strictly on top only) */}
      <div className={`relative md:hidden h-44 w-full team-popout-clip flex ${alignFlexClass} justify-center pt-2`}>
        {hasImage ? (
          <img
            src={member.avatarUrl}
            alt={`${member.name} avatar`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`h-[224px] w-auto max-w-[82%] object-contain ${alignObjectClass} drop-shadow-[0_12px_20px_rgba(0,0,0,0.36)] transition-transform duration-300 group-hover:scale-[1.03]`}
          />
        ) : (
          <div className="mb-3 flex h-28 w-28 items-center justify-center rounded-2xl bg-white/10 font-poster text-4xl font-extrabold text-white">
            {initials || <Pickaxe className="h-9 w-9 site-on-dark-accent" />}
          </div>
        )}
      </div>

      {/* Desktop Character PNG (aligned cleanly to chosen side & vertical alignment) */}
      <div className="pointer-events-none hidden md:block absolute inset-0 team-popout-clip">
        <div
          className={`absolute flex w-[38%] max-w-[360px] ${desktopContainerPosClass} ${alignFlexClass} justify-center ${
            isImageRight ? 'right-6 lg:right-10' : 'left-6 lg:left-10'
          }`}
        >
          {hasImage ? (
            <img
              src={member.avatarUrl}
              alt={`${member.name} avatar`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className={`max-h-full w-auto max-w-full object-contain ${alignObjectClass} drop-shadow-[0_16px_26px_rgba(0,0,0,0.4)] transition-transform duration-300 group-hover:scale-[1.03]`}
            />
          ) : (
            <div className="mb-10 flex h-36 w-36 items-center justify-center rounded-3xl bg-white/10 font-poster text-5xl font-extrabold text-white">
              {initials || <Pickaxe className="h-11 w-11 site-on-dark-accent" />}
            </div>
          )}
        </div>
      </div>

      {/* Member Info Column */}
      <div
        className={`relative z-10 p-6 sm:p-9 lg:p-11 flex flex-col gap-4 ${
          isImageRight
            ? 'md:pr-[42%] lg:pr-[40%] md:items-start md:text-left'
            : 'md:pl-[42%] lg:pl-[40%] md:items-start md:text-left'
        }`}
      >
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
            {member.category}
            <span className="site-on-dark-accent">·</span>
            <span className="site-on-dark-muted tracking-[0.12em]">{member.role}</span>
          </span>
          <h2 className="font-poster text-[clamp(2.2rem,4.5vw,3.6rem)] font-extrabold uppercase leading-none mt-2 text-white break-words">
            {member.name}
          </h2>
        </div>

        {member.bio && (
          <p className="text-sm sm:text-base site-on-dark-text leading-relaxed max-w-2xl">
            {member.bio}
          </p>
        )}

        {member.specialty && (
          <div className="inline-flex items-center self-start rounded-full bg-white/10 px-4 py-1.5 text-xs font-bold site-on-dark-text">
            <span className="uppercase tracking-wider site-on-dark-accent mr-1.5">Focus:</span>
            <span>{member.specialty}</span>
          </div>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleCopyIgn}
            className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white font-mono text-xs font-extrabold site-ink-text hover:site-surface-bg transition-colors"
          >
            {copiedIgn ? (
              <>
                <Check className="w-3.5 h-3.5 site-accent-text" />
                <span>Copied {member.ign}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 site-accent-text" />
                <span>IGN: {member.ign}</span>
              </>
            )}
          </button>

          {member.discordHandle && (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 text-xs font-semibold site-on-dark-text">
              <MessageSquare className="w-3.5 h-3.5 site-on-dark-accent" />
              {member.discordHandle}
            </span>
          )}

          {member.youtubeHandle && (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 text-xs font-semibold site-on-dark-text">
              <Youtube className="w-3.5 h-3.5 site-on-dark-accent" />
              {member.youtubeHandle}
            </span>
          )}

          {validSocialLinks.map((link) => (
            <a
              key={link.id}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition-colors"
            >
              {renderSocialIcon(link)}
              <span>{link.label}</span>
              <ExternalLink className="w-3 h-3 opacity-70" />
            </a>
          ))}
        </div>
      </div>
    </motion.article>
  );
};

export const TeamPage: React.FC<TeamPageProps> = ({ config, onNavigate }) => {
  const members = config.siteCustomization.teamMembers || [];
  const [roleFilter, setRoleFilter] = useState<TeamRoleCategory | 'All'>('All');

  const filtered = useMemo(
    () =>
      roleFilter === 'All'
        ? members
        : members.filter((member) => member.category === roleFilter),
    [members, roleFilter]
  );

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-6 sm:space-y-8">
        {/* Editorial Deep Green Hero Banner */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: 'easeOut' }}
          className="relative overflow-hidden site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(0,0,0,0.14)] flex flex-col md:flex-row md:items-center justify-between gap-6"
        >
          <div
            aria-hidden="true"
            className="hero-glow-breathe pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl"
          />
          <div className="relative z-10 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
              <Users className="w-4 h-4 shrink-0" />
              <span>{config.channelName} · Season 1 Staff &amp; Builders</span>
            </div>
            <h1 className="font-poster text-[clamp(2.1rem,4.6vw,3.9rem)] font-extrabold uppercase leading-none mt-2 text-white">
              MEET THE TEAM
            </h1>
            <p className="text-sm sm:text-base site-on-dark-text mt-3 leading-relaxed">
              The founders, admins, moderators, builders, and helpers keeping Tamil Ulagam SMP fair,
              protected, and fun for every Season 1 player.
            </p>
          </div>
          <div className="relative z-10 shrink-0 self-center md:self-auto">
            <BrandLogo
              logoUrl={config.siteCustomization.logoUrl}
              alt={`${config.channelName} logo`}
              floating
              className="w-24 h-24 sm:w-32 sm:h-32 object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)]"
            />
          </div>
        </motion.section>

        {/* Role Filter Bar */}
        <section className="flex flex-wrap items-center gap-2">
          {(['All', ...TEAM_ROLE_CATEGORIES] as const).map((cat) => {
            const active = roleFilter === cat;
            return (
              <motion.button
                key={cat}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.96 }}
                type="button"
                onClick={() => setRoleFilter(cat)}
                className={`cursor-pointer px-4 py-2 rounded-full text-xs font-extrabold uppercase tracking-wider transition-colors ${
                  active
                    ? 'site-header-bg text-white shadow-sm'
                    : 'bg-white border site-ink-soft-border site-ink-text hover:opacity-85'
                }`}
              >
                {cat}
              </motion.button>
            );
          })}
        </section>

        {/* Alternating Pop-Out Team Banners */}
        {filtered.length === 0 ? (
          <div className="bg-white border site-ink-soft-border rounded-3xl p-8 sm:p-10 text-center shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-3">
            <ShieldCheck className="w-10 h-10 site-accent-text mx-auto" />
            <h2 className="font-poster text-3xl font-extrabold uppercase site-ink-text">
              NO TEAM MEMBERS IN {roleFilter.toUpperCase()}
            </h2>
            <p className="text-sm site-ink-muted max-w-md mx-auto">
              Admins can add members to this role group from the Admin Panel Team tab.
            </p>
            <button
              type="button"
              onClick={() => setRoleFilter('All')}
              className="cursor-pointer inline-flex items-center gap-2 px-6 py-2.5 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
            >
              Show All Members <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <section className="pt-12 sm:pt-20 space-y-20 sm:space-y-24">
            {filtered.map((member, index) => {
              const resolvedSide =
                member.imageSide === 'left' || member.imageSide === 'right'
                  ? member.imageSide
                  : index % 2 === 0
                    ? 'right'
                    : 'left';
              return (
                <TeamMemberBanner
                  key={member.id}
                  member={member}
                  imageSide={resolvedSide}
                />
              );
            })}
          </section>
        )}

        {/* Community CTA Banner */}
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.4, ease: 'easeOut' }}
          className="site-surface-bg rounded-3xl p-6 sm:p-8 shadow-[0_10px_26px_rgba(0,0,0,0.08)] flex flex-col md:flex-row md:items-center justify-between gap-6"
        >
          <div className="space-y-1.5 max-w-2xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] site-accent-text">
              Season 1 — Reborn
            </p>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase leading-none site-ink-text">
              EXPLORE {config.channelName.toUpperCase()} SMP
            </h2>
            <p className="text-sm site-ink-text opacity-75 leading-relaxed">
              Check Java &amp; Bedrock server addresses, survival commands, tools, and live Season 1
              leaderboard standings.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 shrink-0">
            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => onNavigate('smp')}
              className="admin-sheen cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 transition-opacity"
            >
              Open SMP Hub <ArrowRight className="w-4 h-4" />
            </motion.button>
            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => onNavigate('leaderboard')}
              className="cursor-pointer inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white site-ink-text text-xs font-extrabold uppercase tracking-wider hover:opacity-90 transition-opacity"
            >
              View Leaderboard
            </motion.button>
          </div>
        </motion.section>
      </div>
    </div>
  );
};
