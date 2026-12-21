import React from 'react';
import { ArrowRight, Compass, ShieldAlert } from 'lucide-react';
import { DEFAULT_SMP_RULES, type RecruitmentConfig } from '../../types';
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
        <div className="site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(5,46,22,0.14)] flex flex-wrap items-center justify-between gap-6">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
              {resolveBrandTokens(custom.requirementsEyebrow, config.channelName)}
            </p>
            <h1 className="font-poster text-[clamp(2rem,4.5vw,3.75rem)] font-extrabold uppercase leading-none mt-2 text-white">
              {resolveBrandTokens(custom.requirementsTitle, config.channelName)}
            </h1>
            <p className="text-sm sm:text-base text-emerald-50/85 mt-3 max-w-2xl leading-relaxed">
              {resolveBrandTokens(custom.requirementsSubtitle, config.channelName)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('smp')}
            className="cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-white text-sm font-extrabold uppercase tracking-wider text-[#0B3B24] hover:bg-green-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Compass className="w-4 h-4" />
            Open SMP Hub
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* SMP Rules & Punishment Matrix */}
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700 flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4" />
              Community Fair Play
            </p>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase mt-1 text-[#052E16]">
              SMP RULES &amp; PUNISHMENT MATRIX
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {rulesList.map((rule) => (
              <div
                key={`${rule.num}-${rule.title}`}
                className="bg-white border border-[#0B3B24]/10 rounded-2xl p-5 shadow-[0_10px_26px_rgba(5,46,22,0.07)] flex flex-col justify-between gap-4"
              >
                <div>
                  <span className="font-mono text-xs font-bold text-green-700">{rule.num}</span>
                  <h3 className="font-poster text-2xl font-extrabold uppercase mt-1 text-[#052E16]">
                    {rule.title}
                  </h3>
                  <p className="text-sm text-[#052E16]/75 mt-1.5 leading-relaxed">{rule.detail}</p>
                </div>
                <div className="pt-3 border-t border-[#0B3B24]/10 text-xs font-bold text-green-800">
                  Action: {rule.penalty}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 4-Step Joining Guide */}
        <section className="space-y-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700">
              Quick Start
            </p>
            <h2 className="font-poster text-3xl sm:text-4xl font-extrabold uppercase mt-1 text-[#052E16]">
              {custom.processTitle || '4-Step Joining Guide'}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {custom.processSteps.map((step) => (
              <div
                key={step.num}
                className="site-banner-bg text-white rounded-2xl p-5 shadow-[0_12px_28px_rgba(5,46,22,0.14)]"
              >
                <p className="font-poster text-2xl font-extrabold uppercase text-white">
                  {step.label}
                </p>
                <p className="text-sm text-emerald-50/85 mt-2 leading-relaxed">{step.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
