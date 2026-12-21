import React from 'react';
import { ArrowRight, Compass, ShieldAlert } from 'lucide-react';
import { motion } from 'motion/react';
import { DEFAULT_SMP_RULES, type RecruitmentConfig } from '../../types';
import { BrandLogo } from '../BrandLogo';
import { resolveBrandTokens, type PublicPage } from '../SiteLayout';

interface RequirementsPageProps {
  config: RecruitmentConfig;
  onNavigate: (page: PublicPage, programId?: string) => void;
}

export const RequirementsPage: React.FC<RequirementsPageProps> = ({
  config,
  onNavigate,
}) => {
  const custom = config.siteCustomization;
  const rulesList = Array.isArray(custom.smpRules) ? custom.smpRules : DEFAULT_SMP_RULES;

  return (
    <div className="py-8 sm:py-12">
      <div className="site-container space-y-8 sm:space-y-10">
        {/* Page Banner */}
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
              {resolveBrandTokens(custom.requirementsEyebrow, config.channelName)}
            </p>
            <h1 className="font-poster text-[clamp(2rem,4.5vw,3.75rem)] font-extrabold uppercase leading-none mt-2 text-white">
              {resolveBrandTokens(custom.requirementsTitle, config.channelName)}
            </h1>
            <p className="text-sm sm:text-base site-on-dark-text mt-3 leading-relaxed">
              {resolveBrandTokens(custom.requirementsSubtitle, config.channelName)}
            </p>
          </div>
          <div className="relative z-10 flex items-center gap-4 sm:gap-5 shrink-0 self-start md:self-center">
            <BrandLogo
              logoUrl={custom.logoUrl}
              alt={`${config.channelName} logo`}
              floating
              className="w-20 h-20 sm:w-28 sm:h-28 object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.45)] shrink-0"
            />
            <motion.button
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={() => onNavigate('smp')}
              className="admin-sheen cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white text-sm font-extrabold uppercase tracking-wider site-ink-text hover:site-surface-bg transition-colors whitespace-nowrap shrink-0"
            >
              <Compass className="w-4 h-4" />
              Open SMP Hub
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </div>
        </motion.section>

        {/* SMP Rules & Punishment Matrix */}
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" />
              Community Fair Play
            </p>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase mt-1 site-ink-text">
              SMP RULES &amp; PUNISHMENT MATRIX
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {rulesList.map((rule, idx) => (
              <motion.div
                key={`${rule.num}-${rule.title}`}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.12 }}
                transition={{ duration: 0.36, delay: (idx % 3) * 0.06, ease: 'easeOut' }}
                whileHover={{ y: -3 }}
                className="bg-white border site-ink-soft-border rounded-2xl p-5 shadow-[0_10px_26px_rgba(0,0,0,0.07)] flex flex-col justify-between gap-4"
              >
                <div>
                  <span className="font-mono text-xs font-bold site-accent-text">{rule.num}</span>
                  <h3 className="font-poster text-2xl font-extrabold uppercase mt-1 site-ink-text">
                    {rule.title}
                  </h3>
                  <p className="text-sm site-ink-muted mt-1.5 leading-relaxed">{rule.detail}</p>
                </div>
                <div className="pt-3 border-t site-ink-soft-border text-xs font-bold site-accent-text">
                  Action: {rule.penalty}
                </div>
              </motion.div>
            ))}
          </div>
        </section>

        {/* 4-Step Joining Guide */}
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] site-accent-text">
              Quick Start
            </p>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase mt-1 site-ink-text">
              {custom.processTitle || '4-Step Joining Guide'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {custom.processSteps.map((step, idx) => (
              <motion.div
                key={step.num}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.12 }}
                transition={{ duration: 0.36, delay: idx * 0.06, ease: 'easeOut' }}
                whileHover={{ y: -3 }}
                className="site-banner-bg text-white rounded-2xl p-5 shadow-[0_12px_28px_rgba(0,0,0,0.14)]"
              >
                <p className="font-poster text-2xl font-extrabold uppercase text-white">
                  {step.label}
                </p>
                <p className="text-sm site-on-dark-text mt-2 leading-relaxed">{step.detail}</p>
              </motion.div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
