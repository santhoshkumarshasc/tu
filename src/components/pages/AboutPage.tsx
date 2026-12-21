import React from 'react';
import { ArrowRight, Compass, Lock } from 'lucide-react';
import { motion } from 'motion/react';
import type { RecruitmentConfig } from '../../types';
import { BrandLogo } from '../BrandLogo';
import { resolveBrandTokens, type PublicPage } from '../SiteLayout';

interface AboutPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

export const AboutPage: React.FC<AboutPageProps> = ({ config, onNavigate }) => {
  const custom = config.siteCustomization;

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-8 sm:space-y-10">
        {/* Page Header Banner */}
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
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] site-on-dark-accent">
              {resolveBrandTokens(custom.aboutEyebrow, config.channelName)}
            </p>
            <h1 className="font-poster text-[clamp(2rem,4.5vw,3.75rem)] font-extrabold uppercase leading-none mt-2 text-white">
              {resolveBrandTokens(custom.aboutTitle, config.channelName)}
            </h1>
            <p className="text-sm sm:text-base site-on-dark-text mt-3 leading-relaxed">
              {resolveBrandTokens(custom.aboutSubtitle, config.channelName)}
            </p>
          </div>

          <div className="relative z-10 shrink-0 self-center md:self-auto">
            <BrandLogo
              logoUrl={custom.logoUrl}
              alt={`${config.channelName} logo`}
              floating
              className="w-24 h-24 sm:w-32 sm:h-32 object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)]"
            />
          </div>
        </motion.section>

        {/* SMP Features + Official Security Notice */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.4, ease: 'easeOut' }}
              whileHover={{ y: -3 }}
              className="rounded-3xl bg-white border site-ink-soft-border p-6 shadow-[0_12px_30px_rgba(0,0,0,0.08)] space-y-3"
            >
              <p className="font-poster text-2xl font-extrabold uppercase flex items-center gap-2 site-ink-text">
                <Lock className="w-5 h-5 site-accent-text shrink-0" />
                {custom.aboutPermissionTitle}
              </p>
              <p className="text-sm leading-relaxed site-ink-muted whitespace-pre-line">
                {resolveBrandTokens(custom.aboutPermissionBody, config.channelName)}
              </p>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.4, delay: 0.08, ease: 'easeOut' }}
              className="rounded-3xl site-surface-bg p-6 space-y-4"
            >
              <h2 className="font-poster text-2xl font-extrabold uppercase site-ink-text">
                Ready for Season 1?
              </h2>
              <p className="text-sm site-ink-muted">
                Explore server commands and IP details in the SMP Hub, check Season 1 rules, or meet
                the team behind {config.channelName}.
              </p>
              <div className="flex flex-wrap gap-3">
                <motion.button
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => onNavigate('smp')}
                  className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white site-ink-text text-xs font-extrabold uppercase tracking-wider hover:site-surface-bg whitespace-nowrap transition-colors"
                >
                  <Compass className="w-4 h-4 site-accent-text" />
                  Open SMP Hub
                </motion.button>
                <motion.button
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => onNavigate('team')}
                  className="admin-sheen cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 whitespace-nowrap transition-opacity"
                >
                  Meet the Team <ArrowRight className="w-4 h-4" />
                </motion.button>
              </div>
            </motion.div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {custom.aboutResponsibilities.map((item, idx) => (
              <motion.div
                key={`${item.num}-${idx}`}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.15 }}
                transition={{ duration: 0.38, delay: idx * 0.06, ease: 'easeOut' }}
                whileHover={{ y: -3 }}
                className="bg-white border site-ink-soft-border rounded-2xl p-5 shadow-[0_10px_26px_rgba(0,0,0,0.07)]"
              >
                <span className="font-mono text-xs font-bold site-accent-text">{item.num}</span>
                <h3 className="font-poster text-2xl font-extrabold uppercase mt-1 site-ink-text">
                  {item.title}
                </h3>
                <p className="text-sm site-ink-muted mt-1.5 leading-relaxed">{item.detail}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
