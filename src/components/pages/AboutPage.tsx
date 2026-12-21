import React from 'react';
import { ArrowRight, Compass, Lock } from 'lucide-react';
import type { RecruitmentConfig } from '../../types';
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
        <div className="site-header-bg text-white rounded-3xl p-6 sm:p-10 shadow-[0_14px_34px_rgba(5,46,22,0.14)]">
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-green-300">
            {resolveBrandTokens(custom.aboutEyebrow, config.channelName)}
          </p>
          <h1 className="font-poster text-[clamp(2rem,4.5vw,3.75rem)] font-extrabold uppercase leading-none mt-2 text-white">
            {resolveBrandTokens(custom.aboutTitle, config.channelName)}
          </h1>
          <p className="text-sm sm:text-base text-emerald-50/85 mt-3 max-w-2xl leading-relaxed">
            {resolveBrandTokens(custom.aboutSubtitle, config.channelName)}
          </p>
        </div>

        {/* SMP Features + Official Security Notice */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-3xl bg-white border border-[#0B3B24]/10 p-6 shadow-[0_12px_30px_rgba(5,46,22,0.08)] space-y-3">
              <p className="font-poster text-2xl font-extrabold uppercase flex items-center gap-2 text-[#052E16]">
                <Lock className="w-5 h-5 text-green-700 shrink-0" />
                {custom.aboutPermissionTitle}
              </p>
              <p className="text-sm leading-relaxed text-[#052E16]/75 whitespace-pre-line">
                {resolveBrandTokens(custom.aboutPermissionBody, config.channelName)}
              </p>
            </div>

            <div className="rounded-3xl site-surface-bg p-6 space-y-4">
              <h2 className="font-poster text-2xl font-extrabold uppercase text-[#052E16]">
                Ready for Season 1?
              </h2>
              <p className="text-sm text-[#052E16]/80">
                Explore server commands and IP details in the SMP Hub, check Season 1 rules, or meet
                the team behind {config.channelName}.
              </p>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('smp')}
                  className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-[#0B3B24] text-xs font-extrabold uppercase tracking-wider hover:bg-green-50 whitespace-nowrap transition-colors"
                >
                  <Compass className="w-4 h-4 text-green-700" />
                  Open SMP Hub
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('team')}
                  className="cursor-pointer inline-flex items-center gap-2 px-5 py-2.5 rounded-full site-header-bg text-xs font-extrabold uppercase tracking-wider text-white hover:opacity-90 whitespace-nowrap transition-opacity"
                >
                  Meet the Team <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {custom.aboutResponsibilities.map((item, idx) => (
              <div
                key={`${item.num}-${idx}`}
                className="bg-white border border-[#0B3B24]/10 rounded-2xl p-5 shadow-[0_10px_26px_rgba(5,46,22,0.07)]"
              >
                <span className="font-mono text-xs font-bold text-green-700">{item.num}</span>
                <h3 className="font-poster text-2xl font-extrabold uppercase mt-1 text-[#052E16]">
                  {item.title}
                </h3>
                <p className="text-sm text-[#052E16]/75 mt-1.5 leading-relaxed">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
