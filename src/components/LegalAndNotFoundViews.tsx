import React, { useState } from 'react';
import { ArrowLeft, Pickaxe, ShieldCheck } from 'lucide-react';

interface LegalAndNotFoundViewsProps {
  page: 'privacy' | 'terms' | 'not_found';
  channelName?: string;
  logoUrl?: string;
  onBackHome: () => void;
}

export const LegalAndNotFoundViews: React.FC<LegalAndNotFoundViewsProps> = ({
  page,
  channelName = 'Tamil Ulagam',
  logoUrl = '/assets/aistudio/image_de800389.png',
  onBackHome,
}) => {
  const [logoFailed, setLogoFailed] = useState(false);

  if (page === 'not_found') {
    return (
      <div className="min-h-screen bg-[#F0FDF4] site-ink-text p-4 sm:p-8 flex items-center justify-center">
        <div className="max-w-lg w-full bg-white rounded-3xl p-8 sm:p-10 text-center shadow-[0_14px_34px_rgba(5,46,22,0.1)]">
          <p className="font-mono text-sm font-bold text-green-700 uppercase tracking-widest">
            404 · Page Not Found
          </p>
          <h1 className="font-poster text-5xl font-extrabold uppercase mt-2 text-[#052E16]">
            CHUNK NOT LOADED
          </h1>
          <p className="text-sm text-[#052E16]/75 mt-3 leading-relaxed">
            The requested route does not exist on the {channelName} SMP community portal.
          </p>
          <button
            type="button"
            onClick={onBackHome}
            className="mt-6 cursor-pointer inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#0B3B24] text-sm font-extrabold uppercase tracking-wider text-white hover:bg-[#14532D] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to Homepage
          </button>
        </div>
      </div>
    );
  }

  const isPrivacy = page === 'privacy';

  return (
    <div className="min-h-screen bg-[#F0FDF4] site-ink-text">
      <header className="bg-[#0B3B24] text-white">
        <div className="site-container py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {!logoFailed && logoUrl ? (
              <img
                src={logoUrl}
                alt={`${channelName} logo`}
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-10 h-10 object-contain shrink-0"
              />
            ) : (
              <span className="w-9 h-9 rounded-xl bg-green-600 flex items-center justify-center text-white">
                <Pickaxe className="w-5 h-5" />
              </span>
            )}
            <span className="font-poster text-xl sm:text-2xl font-extrabold uppercase tracking-wide text-white">
              {channelName} · SMP Portal
            </span>
          </div>
          <button
            type="button"
            onClick={onBackHome}
            className="cursor-pointer inline-flex items-center gap-2 px-5 py-2 rounded-full bg-white text-[#0B3B24] text-xs font-extrabold uppercase tracking-wider hover:bg-green-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Website
          </button>
        </div>
      </header>

      <main className="site-container py-8 sm:py-12">
        <div className="bg-white rounded-3xl p-6 sm:p-8 space-y-6 shadow-[0_14px_34px_rgba(5,46,22,0.08)]">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-green-700 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              {isPrivacy ? 'Player Data Privacy' : 'Community Terms'}
            </p>
            <h1 className="font-poster text-[clamp(2rem,4vw,3.25rem)] font-extrabold uppercase mt-1">
              {isPrivacy
                ? 'PRIVACY POLICY FOR PLAYERS'
                : 'TAMIL ULAGAM SMP TERMS & GUIDELINES'}
            </h1>
          </div>

          {isPrivacy ? (
            <div className="space-y-4 text-sm leading-relaxed text-[#052E16]/85">
              <p>
                <strong>1. Public Community Information:</strong> Browsing {channelName} SMP server
                IP details, commands, tools, leaderboard standings, team profiles, and rules requires
                no account or personal data.
              </p>
              <p>
                <strong>2. Zero Password Collection:</strong> We never ask for your Microsoft,
                Minecraft, Google, or Discord passwords to join or participate in the server.
              </p>
              <p>
                <strong>3. Admin Authentication:</strong> Google sign-in is used strictly to verify
                authorized {channelName} administrators managing server settings and public rosters.
              </p>
            </div>
          ) : (
            <div className="space-y-4 text-sm leading-relaxed text-[#052E16]/85">
              <p>
                <strong>1. Community Membership:</strong> All players must follow the {channelName}{' '}
                SMP rules, Minecraft EULA, and fair-play guidelines while playing on Java, Bedrock,
                or PojavLauncher.
              </p>
              <p>
                <strong>2. Fair Play &amp; Enforcement:</strong> Admins reserve the right to roll back
                griefed areas, update Season 1 leaderboard rankings, or revoke server access for rule
                violations at any time.
              </p>
              <p>
                <strong>3. Community Safety:</strong> Never share account credentials with anyone.
                Official server announcements are published strictly by {channelName} admins.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
