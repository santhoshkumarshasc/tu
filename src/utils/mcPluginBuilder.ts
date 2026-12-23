export interface PluginBundleConfig {
  siteUrl: string;
  apiSecret: string;
  serverCommandHint: string;
  codeTtlMinutes: number;
  verifiedWebhookEnabled: boolean;
  discordGuildId: string;
  discordAutoNickname: boolean;
  discordNicknamePrefix: string;
  discordVerifiedRoleId: string;
  showTitleOnJoin: boolean;
  titleGradientStart: string;
  titleGradientEnd: string;
  titleHeadline: string;
  titleSubtitleTemplate: string;
  bedrockPrefix: string;
  joinDelaySeconds: number;
  pollIntervalSeconds: number;
  respectRemoteConfig: boolean;
  enableSounds: boolean;
  allowRelink: boolean;
  requireVerifyForChat: boolean;
  blockCommandsWhileUnverified: boolean;
  allowedCommandsWhileUnverified: string[];
  verifiedRewardCommands: string[];
  titleMethod: 'skript' | 'minimessage' | 'vanilla';
  customVerifiedMessage: string;
  customUnverifiedPrompt: string;
  leaderboardSyncEnabled?: boolean;
  leaderboardSyncIntervalSeconds?: number;
  leaderboardMaxPlayers?: number;
  leaderboardBalancePlaceholder?: string;
  leaderboardBuildsPlaceholder?: string;
  leaderboardEventsPlaceholder?: string;
  leaderboardClanPlaceholder?: string;
}

export interface BundleFileEntry {
  path: string;
  content: string;
}

export type PluginArtifactId =
  | 'skript'
  | 'paper'
  | 'config_yml'
  | 'plugin_yml'
  | 'pom_xml'
  | 'build_gradle'
  | 'settings_gradle'
  | 'user_config_json'
  | 'github_workflow'
  | 'readme_md';

export const PLUGIN_VERSION = '3.3.0';

export function sanitizeCommandName(raw: string): string {
  return (
    (raw || '/verify')
      .replace(/^\//, '')
      .split(/\s+/)[0]
      ?.replace(/[^a-zA-Z0-9_-]/g, '')
      .toLowerCase() || 'verify'
  );
}

export function normalizeBaseUrl(raw: string): string {
  const cleaned = (raw || '').trim().replace(/\/verify\/?$/i, '').replace(/\/+$/, '');
  if (!cleaned) return 'https://tamilulagam.in';
  return cleaned;
}

export function escapeYamlDoubleQuoted(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

export function escapeJavaString(value: string): string {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

export function escapeSkriptString(value: string): string {
  return String(value ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ');
}

function getEffectiveSecret(cfg: PluginBundleConfig, includeSecret: boolean): string {
  if (!includeSecret) return 'YOUR_MINECRAFT_PLUGIN_SECRET';
  return (cfg.apiSecret || '').trim() || 'YOUR_MINECRAFT_PLUGIN_SECRET';
}

function getCommandAliases(cleanCmd: string): string[] {
  return ['tuverify', 'linkdiscord'].filter((a) => a.toLowerCase() !== cleanCmd.toLowerCase());
}

export function sanitizeAllowedCommands(list: string[]): string[] {
  const cleaned = (list || [])
    .map((c) => String(c || '').trim().replace(/^\//, '').toLowerCase().slice(0, 32))
    .filter((c) => /^[a-z0-9_-]+$/.test(c));
  return Array.from(new Set(cleaned)).slice(0, 25);
}

export function sanitizeRewardCommands(list: string[]): string[] {
  return (list || [])
    .map((c) => String(c || '').trim().replace(/^\//, '').slice(0, 180))
    .filter(Boolean)
    .slice(0, 10);
}

export function buildVerificationSkript(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): string {
  const includeSecret = options?.includeSecret !== false;
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const apiSecret = getEffectiveSecret(cfg, includeSecret);
  const cleanCmd = sanitizeCommandName(cfg.serverCommandHint);
  const aliases = getCommandAliases(cleanCmd);
  const aliasesLine =
    aliases.length > 0 ? `\n  aliases: ${aliases.map((a) => `/${a}`).join(', ')}` : '';
  const allowedCmds = sanitizeAllowedCommands(cfg.allowedCommandsWhileUnverified);
  const rewardCmds = sanitizeRewardCommands(cfg.verifiedRewardCommands);
  const pollSeconds = Math.max(2, cfg.pollIntervalSeconds > 0 ? cfg.pollIntervalSeconds : 3);
  const joinDelay = Math.max(0, Math.min(30, cfg.joinDelaySeconds ?? 1));
  const titleMethod = cfg.titleMethod === 'vanilla' ? 'vanilla' : 'skript';
  const rewardBlock =
    rewardCmds.length > 0
      ? rewardCmds
          .map((cmd) => {
            const safe = escapeSkriptString(cmd);
            return `      set {_rcmd} to "${safe}"\n      replace all "{PLAYER}" in {_rcmd} with name of {_p}\n      replace all "{DISCORD}" in {_rcmd} with {_discordUser}\n      replace all "{NICKNAME}" in {_rcmd} with {_displayNick}\n      execute console command {_rcmd}`;
          })
          .join('\n')
      : `      # Add reward commands in Admin -> QR & Verify -> User & Plugin Config`;
  const allowedCheck = [cleanCmd, ...aliases, ...allowedCmds]
    .map((c) => `"${c}"`)
    .join(' or ');

  return `# ================================================================
# Tamil Ulagam SMP — Verification Skript v${PLUGIN_VERSION} (Paper / Purpur)
# Requirements: Skript 2.7+ with reqn AND SkJson (or SkBee)
# Features:
#   - Live remote sync of title, expiry, sounds, chat/cmd locks & rewards
#   - Java & Bedrock/Geyser (${cfg.bedrockPrefix || '.'}) auto-detection
#   - RGB gradient Title + Subtitle (Skript hex or vanilla JSON)
#   - One-time verification reward commands ({PLAYER}, {DISCORD}, {NICKNAME})
#   - Commands: /${cleanCmd}, /${cleanCmd} check, /${cleanCmd} relink, /${cleanCmd} info, /${cleanCmd} sync
# ================================================================

options:
  api_base: ${siteUrl}
  api_secret: ${apiSecret}
  auto_title_on_join: ${cfg.showTitleOnJoin ? 'true' : 'false'}
  respect_remote_config: ${cfg.respectRemoteConfig ? 'true' : 'false'}
  bedrock_prefix: ${cfg.bedrockPrefix || '.'}
  join_delay_seconds: ${joinDelay}
  enable_sounds: ${cfg.enableSounds ? 'true' : 'false'}
  allow_relink: ${cfg.allowRelink ? 'true' : 'false'}
  require_verify_for_chat: ${cfg.requireVerifyForChat ? 'true' : 'false'}
  block_commands_while_unverified: ${cfg.blockCommandsWhileUnverified ? 'true' : 'false'}
  # "skript" uses native hex (<#RRGGBB>); "vanilla" uses /minecraft:title JSON
  title_method: ${titleMethod}
  perm_admin: tamilulagam.verify.admin
  perm_bypass: tamilulagam.verify.bypass

function tuEscapeJson(t: text) :: text:
  replace all "\\" in {_t} with "\\\\"
  replace all """" in {_t} with "\\"""
  return {_t}

function tuSyncRemoteConfig():
  send a "GET" request to "{@api_base}/api/minecraft/config" with headers "Authorization: Bearer {@api_secret}"
  set {_res} to last http response
  set {_code} to status code of {_res}
  if {_code} is not 200:
    send "&c[TamilUlagamVerify] Config sync failed (HTTP %{_code}%). Check api_base & api_secret." to console
    stop
  map json {_res}'s body to {_cfg::*}
  if {_cfg::ok} is true:
    set {tu::cfg::showTitleOnJoin} to {_cfg::showTitleOnJoin}
    set {tu::cfg::codeTtlMinutes} to {_cfg::codeTtlMinutes}
    set {tu::cfg::verifyUrl} to {_cfg::verifyUrl}
    set {tu::cfg::enableSounds} to {_cfg::enableSounds}
    set {tu::cfg::allowRelink} to {_cfg::allowRelink}
    set {tu::cfg::requireVerifyForChat} to {_cfg::requireVerifyForChat}
    set {tu::cfg::blockCommandsWhileUnverified} to {_cfg::blockCommandsWhileUnverified}
    set {tu::cfg::verifiedMessage} to {_cfg::customVerifiedMessage}
    set {tu::cfg::unverifiedPrompt} to {_cfg::customUnverifiedPrompt}
    set {tu::cfg::nicknamePrefix} to {_cfg::discordNicknamePrefix}

function tuResyncVerifiedUsers(notifyTarget: text):
  set {_rows::*} to ""
  clear {_rows::*}
  loop all players:
    set {_pName} to tuEscapeJson("%name of loop-player%")
    set {_pUuid} to tuEscapeJson("%uuid of loop-player%")
    set {_vLocal} to "false"
    if {tu::verified::%uuid of loop-player%} is true:
      set {_vLocal} to "true"
    add "{""minecraftName"":""%{_pName}%"",""minecraftUuid"":""%{_pUuid}%"",""verifiedLocally"":%{_vLocal}%}" to {_rows::*}
  set {_joined} to join {_rows::*} with ","
  set {_body} to "{""players"":[%{_joined}%]}"
  send a "POST" request to "{@api_base}/api/minecraft/resync" with headers "Content-Type: application/json" and "Authorization: Bearer {@api_secret}" and body {_body}
  set {_res} to last http response
  set {_code} to status code of {_res}
  if {_code} is not 200:
    if {_notifyTarget} is "console":
      send "&c[TamilUlagamVerify] Verified user resync failed (HTTP %{_code}%)." to console
    else if {_notifyTarget} is not "":
      set {_sender} to ({_notifyTarget} parsed as player)
      if {_sender} is online:
        send "&c[VERIFY] Verified user resync failed (HTTP %{_code}%)." to {_sender}
    stop
  map json {_res}'s body to {_sync::*}
  if {_sync::ok} is true:
    delete {tu::verifiedNames::*}
    loop {_sync::verifiedNames::*}:
      set {tu::verifiedNames::%loop-value%} to true
    set {_vCount} to size of {_sync::verifiedNames::*}
    loop all players:
      set {_isMatched} to false
      loop {_sync::verifiedNames::*}:
        if "%name of loop-player%" is loop-value-2:
          set {_isMatched} to true
      if {_isMatched} is true:
        delete {tu::unverified::%uuid of loop-player%}
        set {tu::verified::%uuid of loop-player%} to true
      else:
        if {tu::verified::%uuid of loop-player%} is true:
          delete {tu::verified::%uuid of loop-player%}
          send "&c[VERIFY] Your website verification was reset by staff. Run &e/verify &cto re-link." to loop-player
    if {_notifyTarget} is "console":
      send "&a[TamilUlagamVerify] Resynced %{_vCount}% verified player(s) with website." to console
    else if {_notifyTarget} is not "":
      set {_sender} to ({_notifyTarget} parsed as player)
      if {_sender} is online:
        send "&a[VERIFY] Resynced &e%{_vCount}% &averified user(s) with the server & website." to {_sender}

function tuBoolSetting(key: text, fallback: boolean) :: boolean:
  if {@respect_remote_config} is true:
    if {tu::cfg::%{_key}%} is set:
      return {tu::cfg::%{_key}%}
  return {_fallback}

function tuAnnounceVerified(p: player, discordUser: text, syncedNick: text):
  delete {tu::unverified::%uuid of {_p}%}
  set {tu::verified::%uuid of {_p}%} to true
  set {_displayNick} to {_syncedNick}
  if {_displayNick} is not set:
    set {_displayNick} to "@%{_discordUser}%"
  if {_displayNick} is "<none>":
    set {_displayNick} to "@%{_discordUser}%"
  set {_msg} to "${escapeSkriptString(cfg.customVerifiedMessage || 'Account linked to Discord @{DISCORD}!')}"
  if {@respect_remote_config} is true:
    if {tu::cfg::verifiedMessage} is set:
      set {_msg} to {tu::cfg::verifiedMessage}
  replace all "{DISCORD}" in {_msg} with {_discordUser}
  replace all "{PLAYER}" in {_msg} with name of {_p}
  replace all "{NICKNAME}" in {_msg} with {_displayNick}
  send title "&a&lVERIFIED!" with subtitle "&fLinked to Discord &b@%{_discordUser}%" to {_p} for 4 seconds with fadein 10 ticks and fadeout 15 ticks
  if tuBoolSetting("enableSounds", {@enable_sounds}) is true:
    play sound "entity.player.levelup" with volume 1 and pitch 1.1 to {_p}
  send "" to {_p}
  send "&a&l[VERIFY] &f%{_msg}%" to {_p}
  if {_syncedNick} is set:
    if {_syncedNick} is not "<none>":
      send "&7Discord server nickname synced to: &e%{_syncedNick}%" to {_p}
  send "" to {_p}
  if {tu::rewarded::%uuid of {_p}%} is not set:
    set {tu::rewarded::%uuid of {_p}%} to true
${rewardBlock}

function tuSendVerifyCode(p: player, forceNew: boolean, notifyAlready: boolean):
  set {_edition} to "java"
  if "{@bedrock_prefix}" is not "":
    if "%name of {_p}%" starts with "{@bedrock_prefix}":
      set {_edition} to "bedrock"
  set {_safeName} to tuEscapeJson("%name of {_p}%")
  set {_safeUuid} to tuEscapeJson("%uuid of {_p}%")
  set {_body} to "{""minecraftName"":""%{_safeName}%"",""minecraftUuid"":""%{_safeUuid}%"",""edition"":""%{_edition}%"",""forceNew"":%{_forceNew}%}"
  send a "POST" request to "{@api_base}/api/minecraft/code" with headers "Content-Type: application/json" and "Authorization: Bearer {@api_secret}" and body {_body}
  set {_res} to last http response
  set {_httpCode} to status code of {_res}
  if {_httpCode} is 401:
    send "&c[TamilUlagamVerify] Invalid api_secret (HTTP 401). Update config from Admin -> QR & Verify." to console
    if {_notifyAlready} is true:
      send "&c[VERIFY] Verification service secret mismatch. Please contact staff." to {_p}
    stop
  if {_httpCode} is not 200:
    if {_notifyAlready} is true:
      send "&c[VERIFY] Could not reach verification portal (HTTP %{_httpCode}%). Try again shortly." to {_p}
    stop
  map json {_res}'s body to {_data::*}
  if {_data::ok} is not true:
    if {_notifyAlready} is true:
      send "&c[VERIFY] Verification error: %{_data::error}%" to {_p}
    stop
  if {_data::alreadyVerified} is true:
    delete {tu::unverified::%uuid of {_p}%}
    set {tu::verified::%uuid of {_p}%} to true
    if {_notifyAlready} is true:
      set {_dUser} to {_data::profile::discordUsername}
      set {_dNick} to {_data::profile::discordSyncedNickname}
      send "" to {_p}
      send "&a&l[VERIFY] &fYour account is already linked to Discord &b@%{_dUser}%&f." to {_p}
      if {_dNick} is set:
        if {_dNick} is not "<none>":
          send "&7Discord Nickname: &e%{_dNick}%" to {_p}
      if tuBoolSetting("allowRelink", {@allow_relink}) is true:
        send "&7Want to link a different Discord account? Run &e/${cleanCmd} relink" to {_p}
      send "" to {_p}
    stop
  set {_code} to {_data::code}
  set {_url} to {_data::directVerifyUrl}
  if {_url} is not set:
    set {_url} to "{@api_base}/verify"
  set {_ttl} to {_data::codeTtlMinutes}
  if {_ttl} is not set:
    set {_ttl} to ${cfg.codeTtlMinutes}
  if {_code} is set:
    delete {tu::verified::%uuid of {_p}%}
    set {tu::unverified::%uuid of {_p}%} to true
    if "{@title_method}" is "vanilla":
      set {_rawTitle} to {_data::titleGradient::rawJsonTitle}
      set {_rawSub} to {_data::titleGradient::rawJsonSubtitle}
      execute console command "minecraft:title %name of {_p}% times 10 160 20"
      execute console command "minecraft:title %name of {_p}% subtitle %{_rawSub}%"
      execute console command "minecraft:title %name of {_p}% title %{_rawTitle}%"
    else:
      set {_skTitle} to {_data::titleGradient::skriptTitle}
      set {_skSub} to {_data::titleGradient::skriptSubtitle}
      send title (colored {_skTitle}) with subtitle (colored {_skSub}) to {_p} for 8 seconds with fadein 10 ticks and fadeout 20 ticks
    if tuBoolSetting("enableSounds", {@enable_sounds}) is true:
      play sound "block.note_block.chime" with volume 1 and pitch 1.2 to {_p}
    send "" to {_p}
    send "&a&l[VERIFY] &fYour one-time code is &e&l%{_code}% &7(expires in %{_ttl}% min)." to {_p}
    send formatted "<tooltip:&aClick to open verification page><url:%{_url}%>&b&nClick here to verify with Discord &7(Code: %{_code}%)<reset>" to {_p}
    send "&7Run &f/${cleanCmd} check &7after completing Discord login on the site." to {_p}
    send "" to {_p}

on load:
  tuSyncRemoteConfig()
  tuResyncVerifiedUsers("console")

on join:
  delete {tu::unverified::%uuid of player%}
  wait {@join_delay_seconds} seconds
  if player is online:
    if tuBoolSetting("showTitleOnJoin", {@auto_title_on_join}) is true:
      tuSendVerifyCode(player, false, false)

on quit:
  delete {tu::unverified::%uuid of player%}

on chat:
  if tuBoolSetting("requireVerifyForChat", {@require_verify_for_chat}) is true:
    if player does not have permission "{@perm_bypass}":
      if {tu::verified::%uuid of player%} is not true:
        cancel event
        set {_prompt} to "${escapeSkriptString(cfg.customUnverifiedPrompt || 'Run /verify or open {URL} to link your Discord account.')}"
        replace all "{URL}" in {_prompt} with "{@api_base}/verify"
        send "&c[VERIFY] &f%{_prompt}%" to player

on command:
  if tuBoolSetting("blockCommandsWhileUnverified", {@block_commands_while_unverified}) is true:
    if sender is a player:
      if player does not have permission "{@perm_bypass}":
        if {tu::verified::%uuid of player%} is not true:
          set {_base} to lowercase command
          if {_base} is not ${allowedCheck}:
            cancel event
            send "&c[VERIFY] &fPlease verify your account first with &e/${cleanCmd}&f." to player

every 120 seconds:
  tuResyncVerifiedUsers("")

every ${pollSeconds} seconds:
  loop all players:
    if {tu::unverified::%uuid of loop-player%} is true:
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%name of loop-player%&uuid=%uuid of loop-player%" with headers "Authorization: Bearer {@api_secret}"
      set {_res} to last http response
      if status code of {_res} is 200:
        map json {_res}'s body to {_st::*}
        if {_st::verified} is true:
          tuAnnounceVerified(loop-player, "%{_st::profile::discordUsername}%", "%{_st::profile::discordSyncedNickname}%")

command /${cleanCmd} [<text>]:${aliasesLine}
  trigger:
    if arg-1 is "help" or "?":
      send "&a&l[VERIFY] &fCommands:" to player
      send " &e/${cleanCmd} &7- View status or get your verification code" to player
      send " &e/${cleanCmd} check &7- Check Discord verification status now" to player
      if tuBoolSetting("allowRelink", {@allow_relink}) is true:
        send " &e/${cleanCmd} relink &7- Generate a fresh code to re-link Discord" to player
      if player has permission "{@perm_admin}":
        send " &e/${cleanCmd} info &7- Show active verification plugin config" to player
        send " &e/${cleanCmd} sync &7- Sync config & verified users with Website" to player
      stop
    if arg-1 is "info":
      if player does not have permission "{@perm_admin}":
        send "&cNo permission." to player
        stop
      send "&a[VERIFY] &fTamil Ulagam Verify v${PLUGIN_VERSION}" to player
      send "&7API Base: &f{@api_base}" to player
      send "&7Prefix: &f%{tu::cfg::nicknamePrefix}%" to player
      send "&7Join Title: &f%tuBoolSetting("showTitleOnJoin", {@auto_title_on_join})% &7| Sounds: &f%tuBoolSetting("enableSounds", {@enable_sounds})%" to player
      send "&7Chat Lock: &f%tuBoolSetting("requireVerifyForChat", {@require_verify_for_chat})% &7| Cmd Lock: &f%tuBoolSetting("blockCommandsWhileUnverified", {@block_commands_while_unverified})%" to player
      stop
    if arg-1 is "sync" or "reload":
      if player does not have permission "{@perm_admin}":
        send "&cYou do not have permission to sync verification config." to player
        stop
      tuSyncRemoteConfig()
      tuResyncVerifiedUsers("%name of player%")
      send "&a[VERIFY] Synced remote verification settings & user roster from {@api_base}." to player
      stop
    if arg-1 is "check" or "status":
      send a "GET" request to "{@api_base}/api/minecraft/status?player=%name of player%&uuid=%uuid of player%" with headers "Authorization: Bearer {@api_secret}"
      set {_res} to last http response
      if status code of {_res} is not 200:
        send "&c[VERIFY] Unable to check verification status right now (HTTP %status code of {_res}%)." to player
        stop
      map json {_res}'s body to {_st::*}
      if {_st::verified} is true:
        tuAnnounceVerified(player, "%{_st::profile::discordUsername}%", "%{_st::profile::discordSyncedNickname}%")
      else:
        send "&cNot verified yet! Open &b{@api_base}/verify &cor run &e/${cleanCmd}&c." to player
      stop
    if arg-1 is "new" or "relink":
      if tuBoolSetting("allowRelink", {@allow_relink}) is not true:
        send "&c[VERIFY] Re-linking is currently disabled by server staff." to player
        stop
      tuSendVerifyCode(player, true, true)
      stop
    tuSendVerifyCode(player, false, true)`;
}

export function buildPaperPluginJava(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): string {
  const includeSecret = options?.includeSecret !== false;
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const apiSecret = getEffectiveSecret(cfg, includeSecret);
  const cleanCmd = sanitizeCommandName(cfg.serverCommandHint);

  return `// TamilUlagamVerify.java — v${PLUGIN_VERSION} (Paper / Purpur 1.20.4–1.21.x)
// Features: Live Admin Config Sync, MiniMessage RGB Gradient Title, Discord Nickname Sync,
// Optional Chat/Command Restrictions, & One-Time Verification Reward Commands.
package in.tamilulagam.verify;

import com.google.gson.*;
import io.papermc.paper.event.player.AsyncChatEvent;
import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.event.ClickEvent;
import net.kyori.adventure.text.event.HoverEvent;
import net.kyori.adventure.text.minimessage.MiniMessage;
import net.kyori.adventure.title.Title;
import org.bukkit.Bukkit;
import org.bukkit.Material;
import org.bukkit.OfflinePlayer;
import org.bukkit.Sound;
import org.bukkit.Statistic;
import org.bukkit.command.*;
import org.bukkit.configuration.file.YamlConfiguration;
import org.bukkit.entity.Player;
import org.bukkit.event.*;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.event.player.PlayerQuitEvent;
import org.bukkit.plugin.RegisteredServiceProvider;
import org.bukkit.plugin.java.JavaPlugin;
import org.bukkit.scheduler.BukkitTask;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Method;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public final class TamilUlagamVerify extends JavaPlugin implements Listener, TabExecutor {
  private final ExecutorService httpPool = Executors.newFixedThreadPool(4, r -> {
    Thread t = new Thread(r, "TamilUlagamVerify-HTTP");
    t.setDaemon(true);
    return t;
  });
  private final HttpClient http = HttpClient.newBuilder()
      .version(HttpClient.Version.HTTP_1_1)
      .executor(httpPool)
      .connectTimeout(Duration.ofSeconds(4))
      .build();
  private final MiniMessage mm = MiniMessage.miniMessage();
  private final Set<UUID> pendingPlayers = ConcurrentHashMap.newKeySet();
  private final Set<UUID> verifiedPlayers = ConcurrentHashMap.newKeySet();
  private final Map<UUID, Long> fastBurstUntil = new ConcurrentHashMap<>();
  private final AtomicBoolean pollInFlight = new AtomicBoolean(false);
  private final Set<String> rewardedUuids = ConcurrentHashMap.newKeySet();
  private final Set<String> cachedVerifiedNames = ConcurrentHashMap.newKeySet();
  private final Set<String> cachedVerifiedUuids = ConcurrentHashMap.newKeySet();

  private File rewardsFile;
  private YamlConfiguration rewardsYaml;
  private File verifiedCacheFile;
  private YamlConfiguration verifiedCacheYaml;

  // Local config.yml defaults
  private String apiBase;
  private String apiSecret;
  private String commandName;
  private String bedrockPrefix;
  private boolean autoTitleOnJoin;
  private boolean respectRemoteConfig;
  private boolean enableSounds;
  private boolean allowRelink;
  private boolean requireVerifyForChat;
  private boolean blockCommandsWhileUnverified;
  private Set<String> allowedCommands = new HashSet<>();
  private List<String> rewardCommands = new ArrayList<>();
  private int joinDelaySeconds;
  private int pollIntervalSeconds;
  private int resyncIntervalSeconds;
  private int requestTimeoutSeconds;
  private String msgVerified;
  private String msgPrompt;
  private String msgChatBlocked;
  private String msgCommandBlocked;
  private boolean leaderboardSyncEnabled;
  private int leaderboardSyncIntervalSeconds;
  private int leaderboardMaxPlayers;
  private int leaderboardBatchSize;
  private boolean collectBuildsFromBlocks;
  private String leaderboardServerName;
  private String lbBalancePlaceholder;
  private String lbBuildsPlaceholder;
  private String lbEventsPlaceholder;
  private String lbClanPlaceholder;

  // Optional reflection hooks (Vault Economy + PlaceholderAPI, zero compile dependencies)
  private volatile Object vaultEconomy = null;
  private volatile Method vaultGetBalanceOfflineMethod = null;
  private volatile Method papiSetPlaceholdersMethod = null;

  // Live remote overrides synced from /api/minecraft/config
  private volatile Boolean remoteShowTitleOnJoin = null;
  private volatile Boolean remoteEnableSounds = null;
  private volatile Boolean remoteAllowRelink = null;
  private volatile Boolean remoteRequireChat = null;
  private volatile Boolean remoteBlockCommands = null;
  private volatile List<String> remoteRewardCommands = null;
  private volatile Set<String> remoteAllowedCommands = null;
  private volatile String remoteVerifiedMsg = null;
  private volatile String remoteUnverifiedPrompt = null;
  private volatile String remoteNicknamePrefix = null;
  private volatile String remoteVerifyUrl = null;
  private volatile Boolean remoteLeaderboardEnabled = null;
  private volatile Integer remoteLeaderboardInterval = null;
  private volatile Integer remoteLeaderboardMaxPlayers = null;
  private volatile String remoteLbBalancePlaceholder = null;
  private volatile String remoteLbBuildsPlaceholder = null;
  private volatile String remoteLbEventsPlaceholder = null;
  private volatile String remoteLbClanPlaceholder = null;
  private volatile int lastSyncedLeaderboardPlayers = 0;
  private volatile boolean leaderboard404Suppressed = false;
  private final AtomicBoolean leaderboardSyncInFlight = new AtomicBoolean(false);
  private BukkitTask pollTask;
  private BukkitTask fastBurstTask;
  private BukkitTask resyncTask;
  private BukkitTask leaderboardTask;

  private static final Material[] BUILD_STAT_MATERIALS = new Material[] {
      Material.COBBLESTONE,
      Material.STONE,
      Material.OAK_PLANKS,
      Material.SPRUCE_PLANKS,
      Material.STONE_BRICKS,
      Material.DEEPSLATE_BRICKS,
      Material.BRICKS,
      Material.GLASS,
      Material.QUARTZ_BLOCK,
      Material.WHITE_CONCRETE
  };

  @Override
  public void onEnable() {
    saveDefaultConfig();
    loadRewardsData();
    loadVerifiedCache();
    loadLocalConfig();
    setupOptionalIntegrations();

    getServer().getPluginManager().registerEvents(this, this);
    PluginCommand cmd = getCommand(commandName);
    if (cmd != null) {
      cmd.setExecutor(this);
      cmd.setTabCompleter(this);
    } else {
      getLogger().warning("Command '/" + commandName + "' is missing from plugin.yml!");
    }

    syncRemoteConfigAsync(null);
    startPollingTask();
    startFastBurstTask();
    startResyncTask();
    startLeaderboardTask();
    getLogger().info("TamilUlagamVerify v${PLUGIN_VERSION} enabled (full leaderboard + fast poll) -> " + apiBase);
  }

  @Override
  public void onDisable() {
    if (pollTask != null) pollTask.cancel();
    if (fastBurstTask != null) fastBurstTask.cancel();
    if (resyncTask != null) resyncTask.cancel();
    if (leaderboardTask != null) leaderboardTask.cancel();
    httpPool.shutdownNow();
    saveRewardsData();
    saveVerifiedCache();
    pendingPlayers.clear();
    verifiedPlayers.clear();
    fastBurstUntil.clear();
  }

  private void loadRewardsData() {
    rewardsFile = new File(getDataFolder(), "rewarded-players.yml");
    if (!rewardsFile.exists()) {
      getDataFolder().mkdirs();
      try {
        rewardsFile.createNewFile();
      } catch (IOException ex) {
        getLogger().warning("Could not create rewarded-players.yml: " + ex.getMessage());
      }
    }
    rewardsYaml = YamlConfiguration.loadConfiguration(rewardsFile);
    rewardedUuids.clear();
    rewardedUuids.addAll(rewardsYaml.getStringList("rewarded"));
  }

  private void saveRewardsData() {
    if (rewardsYaml == null || rewardsFile == null) return;
    rewardsYaml.set("rewarded", new ArrayList<>(rewardedUuids));
    try {
      rewardsYaml.save(rewardsFile);
    } catch (IOException ex) {
      getLogger().warning("Could not save rewarded-players.yml: " + ex.getMessage());
    }
  }

  private void loadVerifiedCache() {
    verifiedCacheFile = new File(getDataFolder(), "verified-players.yml");
    if (!verifiedCacheFile.exists()) {
      getDataFolder().mkdirs();
      try {
        verifiedCacheFile.createNewFile();
      } catch (IOException ex) {
        getLogger().warning("Could not create verified-players.yml: " + ex.getMessage());
      }
    }
    verifiedCacheYaml = YamlConfiguration.loadConfiguration(verifiedCacheFile);
    cachedVerifiedNames.clear();
    cachedVerifiedUuids.clear();
    for (String n : verifiedCacheYaml.getStringList("verified-names")) {
      if (n != null && !n.isBlank()) cachedVerifiedNames.add(n.trim().toLowerCase(Locale.ROOT));
    }
    for (String u : verifiedCacheYaml.getStringList("verified-uuids")) {
      if (u != null && !u.isBlank()) cachedVerifiedUuids.add(u.trim().toLowerCase(Locale.ROOT));
    }
    for (Player online : Bukkit.getOnlinePlayers()) {
      String uuidStr = online.getUniqueId().toString().toLowerCase(Locale.ROOT);
      String lowerName = online.getName().toLowerCase(Locale.ROOT);
      if (cachedVerifiedUuids.contains(uuidStr) || cachedVerifiedNames.contains(lowerName)) {
        verifiedPlayers.add(online.getUniqueId());
      }
    }
  }

  private synchronized void saveVerifiedCache() {
    if (verifiedCacheYaml == null || verifiedCacheFile == null) return;
    verifiedCacheYaml.set("verified-names", new ArrayList<>(cachedVerifiedNames));
    verifiedCacheYaml.set("verified-uuids", new ArrayList<>(cachedVerifiedUuids));
    try {
      verifiedCacheYaml.save(verifiedCacheFile);
    } catch (IOException ex) {
      getLogger().warning("Could not save verified-players.yml: " + ex.getMessage());
    }
  }

  private void markPlayerCachedVerified(String playerName, UUID uuid) {
    boolean changed = false;
    if (playerName != null && !playerName.isBlank()) {
      if (cachedVerifiedNames.add(playerName.trim().toLowerCase(Locale.ROOT))) changed = true;
    }
    if (uuid != null) {
      if (cachedVerifiedUuids.add(uuid.toString().toLowerCase(Locale.ROOT))) changed = true;
    }
    if (changed) saveVerifiedCache();
  }

  private void unmarkPlayerCachedVerified(String playerName, UUID uuid) {
    boolean changed = false;
    if (playerName != null && !playerName.isBlank()) {
      if (cachedVerifiedNames.remove(playerName.trim().toLowerCase(Locale.ROOT))) changed = true;
    }
    if (uuid != null) {
      if (cachedVerifiedUuids.remove(uuid.toString().toLowerCase(Locale.ROOT))) changed = true;
    }
    if (changed) saveVerifiedCache();
  }

  private void loadLocalConfig() {
    reloadConfig();
    apiBase = getConfig().getString("api-base", "${escapeJavaString(siteUrl)}").replaceAll("/+$", "");
    apiSecret = getConfig().getString("api-secret", "${escapeJavaString(apiSecret)}").trim();
    commandName = getConfig().getString("command-name", "${escapeJavaString(cleanCmd)}").replaceFirst("^/", "").trim().toLowerCase(Locale.ROOT);
    bedrockPrefix = getConfig().getString("bedrock-prefix", "${escapeJavaString(cfg.bedrockPrefix || '.')}");
    autoTitleOnJoin = getConfig().getBoolean("auto-title-on-join", ${cfg.showTitleOnJoin ? 'true' : 'false'});
    respectRemoteConfig = getConfig().getBoolean("respect-remote-config", ${cfg.respectRemoteConfig ? 'true' : 'false'});
    enableSounds = getConfig().getBoolean("enable-sounds", ${cfg.enableSounds ? 'true' : 'false'});
    allowRelink = getConfig().getBoolean("allow-relink", ${cfg.allowRelink ? 'true' : 'false'});
    requireVerifyForChat = getConfig().getBoolean("restrictions.require-verify-for-chat", ${cfg.requireVerifyForChat ? 'true' : 'false'});
    blockCommandsWhileUnverified = getConfig().getBoolean("restrictions.block-commands-while-unverified", ${cfg.blockCommandsWhileUnverified ? 'true' : 'false'});
    joinDelaySeconds = Math.max(0, Math.min(30, getConfig().getInt("join-delay-seconds", ${cfg.joinDelaySeconds})));
    pollIntervalSeconds = Math.max(0, Math.min(300, getConfig().getInt("poll-interval-seconds", ${cfg.pollIntervalSeconds})));
    resyncIntervalSeconds = Math.max(0, Math.min(3600, getConfig().getInt("resync-interval-seconds", 120)));
    requestTimeoutSeconds = Math.max(2, Math.min(30, getConfig().getInt("request-timeout-seconds", 5)));

    Set<String> cmds = new HashSet<>();
    for (String c : getConfig().getStringList("restrictions.allowed-commands")) {
      String clean = c.trim().replaceFirst("^/", "").toLowerCase(Locale.ROOT);
      if (!clean.isEmpty()) cmds.add(clean);
    }
    allowedCommands = cmds;
    rewardCommands = new ArrayList<>(getConfig().getStringList("verified-reward-commands"));

    msgVerified = getConfig().getString("messages.verified", "${escapeJavaString(cfg.customVerifiedMessage || 'Account linked to Discord @{DISCORD}!')}");
    msgPrompt = getConfig().getString("messages.unverified-prompt", "${escapeJavaString(cfg.customUnverifiedPrompt || 'Run /verify or open {URL} to link your Discord account.')}");
    msgChatBlocked = getConfig().getString("messages.chat-blocked", "<red>[VERIFY]</red> <white>Please verify your Discord account before chatting: <yellow>/{CMD}</yellow>");
    msgCommandBlocked = getConfig().getString("messages.command-blocked", "<red>[VERIFY]</red> <white>Please verify your Discord account first using <yellow>/{CMD}</yellow>");
    leaderboardSyncEnabled = getConfig().getBoolean("leaderboard-sync.enabled", ${cfg.leaderboardSyncEnabled !== false ? 'true' : 'false'});
    leaderboardSyncIntervalSeconds = Math.max(15, Math.min(3600, getConfig().getInt("leaderboard-sync.interval-seconds", ${Math.max(15, Math.min(3600, cfg.leaderboardSyncIntervalSeconds ?? 120))})));
    leaderboardMaxPlayers = Math.max(0, Math.min(5000, getConfig().getInt("leaderboard-sync.max-players", ${Math.max(0, Math.min(5000, cfg.leaderboardMaxPlayers ?? 0))})));
    leaderboardBatchSize = Math.max(25, Math.min(500, getConfig().getInt("leaderboard-sync.batch-size", 150)));
    collectBuildsFromBlocks = getConfig().getBoolean("leaderboard-sync.collect-builds-from-blocks", true);
    leaderboardServerName = getConfig().getString("leaderboard-sync.server-name", "").trim();
    lbBalancePlaceholder = getConfig().getString("leaderboard-sync.placeholders.balance", "${escapeJavaString(cfg.leaderboardBalancePlaceholder || '')}").trim();
    lbBuildsPlaceholder = getConfig().getString("leaderboard-sync.placeholders.builds", "${escapeJavaString(cfg.leaderboardBuildsPlaceholder || '')}").trim();
    lbEventsPlaceholder = getConfig().getString("leaderboard-sync.placeholders.events", "${escapeJavaString(cfg.leaderboardEventsPlaceholder || '')}").trim();
    lbClanPlaceholder = getConfig().getString("leaderboard-sync.placeholders.clan", "${escapeJavaString(cfg.leaderboardClanPlaceholder || '')}").trim();
  }

  private void setupOptionalIntegrations() {
    vaultEconomy = null;
    vaultGetBalanceOfflineMethod = null;
    papiSetPlaceholdersMethod = null;
    try {
      if (getServer().getPluginManager().isPluginEnabled("Vault")) {
        Class<?> ecoClass = Class.forName("net.milkbowl.vault.economy.Economy");
        RegisteredServiceProvider<?> rsp = getServer().getServicesManager().getRegistration(ecoClass);
        if (rsp != null && rsp.getProvider() != null) {
          vaultEconomy = rsp.getProvider();
          vaultGetBalanceOfflineMethod = ecoClass.getMethod("getBalance", OfflinePlayer.class);
          getLogger().info("Hooked Vault Economy for Balance leaderboard sync.");
        }
      }
    } catch (Throwable ignored) {}
    try {
      if (getServer().getPluginManager().isPluginEnabled("PlaceholderAPI")) {
        Class<?> papiClass = Class.forName("me.clip.placeholderapi.PlaceholderAPI");
        papiSetPlaceholdersMethod = papiClass.getMethod("setPlaceholders", OfflinePlayer.class, String.class);
        getLogger().info("Hooked PlaceholderAPI for custom Balance/Builds/Events/Clan stats.");
      }
    } catch (Throwable ignored) {}
  }

  private boolean effLeaderboardEnabled() {
    return (respectRemoteConfig && remoteLeaderboardEnabled != null) ? remoteLeaderboardEnabled : leaderboardSyncEnabled;
  }

  private int effLeaderboardIntervalSeconds() {
    return (respectRemoteConfig && remoteLeaderboardInterval != null) ? remoteLeaderboardInterval : leaderboardSyncIntervalSeconds;
  }

  private int effLeaderboardMaxPlayers() {
    return (respectRemoteConfig && remoteLeaderboardMaxPlayers != null) ? remoteLeaderboardMaxPlayers : leaderboardMaxPlayers;
  }

  private String effLbPlaceholder(String remoteVal, String localVal) {
    if (respectRemoteConfig && remoteVal != null && !remoteVal.isBlank()) return remoteVal;
    return localVal == null ? "" : localVal;
  }

  private double resolveVaultBalance(OfflinePlayer op) {
    if (vaultEconomy == null || vaultGetBalanceOfflineMethod == null) return -1.0;
    try {
      Object val = vaultGetBalanceOfflineMethod.invoke(vaultEconomy, op);
      if (val instanceof Number n) {
        double d = n.doubleValue();
        return Double.isFinite(d) && d >= 0 ? Math.round(d * 10.0) / 10.0 : -1.0;
      }
    } catch (Throwable ignored) {}
    return -1.0;
  }

  private double resolvePapiNumber(OfflinePlayer op, String placeholder) {
    if (papiSetPlaceholdersMethod == null || placeholder == null || placeholder.isBlank()) return -1.0;
    try {
      Object rawObj = papiSetPlaceholdersMethod.invoke(null, op, placeholder);
      if (rawObj == null) return -1.0;
      String raw = String.valueOf(rawObj).trim();
      if (raw.isEmpty() || raw.equalsIgnoreCase(placeholder) || (raw.startsWith("%") && raw.endsWith("%"))) return -1.0;
      raw = raw.replaceAll("\\u00A7[0-9a-fA-Fk-oK-OrRxX]", "").replaceAll("<[^>]+>", "").trim();
      String lower = raw.toLowerCase(Locale.ROOT);
      double multiplier = 1.0;
      if (lower.endsWith("k")) { multiplier = 1_000.0; lower = lower.substring(0, lower.length() - 1); }
      else if (lower.endsWith("m")) { multiplier = 1_000_000.0; lower = lower.substring(0, lower.length() - 1); }
      else if (lower.endsWith("b")) { multiplier = 1_000_000_000.0; lower = lower.substring(0, lower.length() - 1); }
      String numeric = lower.replaceAll("[^0-9.]", "");
      if (numeric.isEmpty()) return -1.0;
      double parsed = Double.parseDouble(numeric) * multiplier;
      return Double.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 10.0) / 10.0 : -1.0;
    } catch (Throwable ignored) {
      return -1.0;
    }
  }

  private String resolvePapiText(OfflinePlayer op, String placeholder) {
    if (papiSetPlaceholdersMethod == null || placeholder == null || placeholder.isBlank()) return "";
    try {
      Object rawObj = papiSetPlaceholdersMethod.invoke(null, op, placeholder);
      if (rawObj == null) return "";
      String raw = String.valueOf(rawObj).trim();
      if (raw.isEmpty() || raw.equalsIgnoreCase(placeholder) || (raw.startsWith("%") && raw.endsWith("%"))) return "";
      raw = raw.replaceAll("\\u00A7[0-9a-fA-Fk-oK-OrRxX]", "").replaceAll("<[^>]+>", "").trim();
      if (raw.equalsIgnoreCase("none") || raw.equalsIgnoreCase("null") || raw.equals("-")) return "";
      return raw.length() > 40 ? raw.substring(0, 40) : raw;
    } catch (Throwable ignored) {
      return "";
    }
  }

  private boolean effShowTitleOnJoin() {
    return (respectRemoteConfig && remoteShowTitleOnJoin != null) ? remoteShowTitleOnJoin : autoTitleOnJoin;
  }

  private boolean effEnableSounds() {
    return (respectRemoteConfig && remoteEnableSounds != null) ? remoteEnableSounds : enableSounds;
  }

  private boolean effAllowRelink() {
    return (respectRemoteConfig && remoteAllowRelink != null) ? remoteAllowRelink : allowRelink;
  }

  private boolean effRequireChat() {
    return (respectRemoteConfig && remoteRequireChat != null) ? remoteRequireChat : requireVerifyForChat;
  }

  private boolean effBlockCommands() {
    return (respectRemoteConfig && remoteBlockCommands != null) ? remoteBlockCommands : blockCommandsWhileUnverified;
  }

  private Set<String> effAllowedCommands() {
    Set<String> base = new HashSet<>((respectRemoteConfig && remoteAllowedCommands != null) ? remoteAllowedCommands : allowedCommands);
    base.add(commandName);
    PluginCommand cmd = getCommand(commandName);
    if (cmd != null) {
      for (String alias : cmd.getAliases()) base.add(alias.toLowerCase(Locale.ROOT));
    }
    return base;
  }

  private List<String> effRewardCommands() {
    return (respectRemoteConfig && remoteRewardCommands != null) ? remoteRewardCommands : rewardCommands;
  }

  private String effVerifiedMessage() {
    return (respectRemoteConfig && remoteVerifiedMsg != null && !remoteVerifiedMsg.isBlank()) ? remoteVerifiedMsg : msgVerified;
  }

  private String effPromptMessage() {
    return (respectRemoteConfig && remoteUnverifiedPrompt != null && !remoteUnverifiedPrompt.isBlank()) ? remoteUnverifiedPrompt : msgPrompt;
  }

  private String effVerifyUrl() {
    return (remoteVerifyUrl != null && !remoteVerifyUrl.isBlank()) ? remoteVerifyUrl : apiBase + "/verify";
  }

  private void startPollingTask() {
    if (pollTask != null) {
      pollTask.cancel();
      pollTask = null;
    }
    if (pollIntervalSeconds <= 0) return;
    long ticks = Math.max(20L, pollIntervalSeconds * 20L);
    pollTask = getServer().getScheduler().runTaskTimerAsynchronously(this, () -> {
      pollPendingPlayersBatch(false);
    }, ticks, ticks);
  }

  private void startFastBurstTask() {
    if (fastBurstTask != null) {
      fastBurstTask.cancel();
      fastBurstTask = null;
    }
    // High-frequency 2-second check ONLY while players have recently requested/opened /verify (up to 90s)
    fastBurstTask = getServer().getScheduler().runTaskTimerAsynchronously(this, () -> {
      if (fastBurstUntil.isEmpty()) return;
      long now = System.currentTimeMillis();
      fastBurstUntil.entrySet().removeIf(entry -> entry.getValue() <= now || getServer().getPlayer(entry.getKey()) == null);
      if (!fastBurstUntil.isEmpty()) {
        pollPendingPlayersBatch(true);
      }
    }, 40L, 40L);
  }

  private void pollPendingPlayersBatch(boolean fastBurstOnly) {
    if (!pollInFlight.compareAndSet(false, true)) return;
    try {
      Set<UUID> candidates = new HashSet<>(pendingPlayers);
      if (fastBurstOnly) {
        candidates.retainAll(fastBurstUntil.keySet());
      }
      if (candidates.isEmpty()) return;

      JsonArray batch = new JsonArray();
      Map<String, UUID> nameToUuid = new HashMap<>();
      Map<String, UUID> uuidStrToUuid = new HashMap<>();

      for (UUID uuid : candidates) {
        Player p = getServer().getPlayer(uuid);
        if (p == null || !p.isOnline()) {
          pendingPlayers.remove(uuid);
          fastBurstUntil.remove(uuid);
          continue;
        }
        String edition = (!bedrockPrefix.isEmpty() && p.getName().startsWith(bedrockPrefix)) ? "bedrock" : "java";
        JsonObject row = new JsonObject();
        row.addProperty("minecraftName", p.getName());
        row.addProperty("minecraftUuid", p.getUniqueId().toString());
        row.addProperty("edition", edition);
        row.addProperty("verifiedLocally", false);
        batch.add(row);
        nameToUuid.put(p.getName().toLowerCase(Locale.ROOT), p.getUniqueId());
        uuidStrToUuid.put(p.getUniqueId().toString().toLowerCase(Locale.ROOT), p.getUniqueId());
      }

      if (batch.isEmpty()) return;

      JsonObject payload = new JsonObject();
      payload.add("players", batch);

      HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/poll"))
          .timeout(Duration.ofSeconds(requestTimeoutSeconds))
          .header("Content-Type", "application/json")
          .header("Authorization", "Bearer " + apiSecret)
          .POST(HttpRequest.BodyPublishers.ofString(payload.toString()))
          .build();

      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      if (resp.statusCode() == 404) {
        // Fallback for older servers without /api/minecraft/poll
        for (UUID uuid : Set.copyOf(candidates)) {
          Player p = getServer().getPlayer(uuid);
          if (p != null && p.isOnline()) checkPlayerStatus(p, false);
        }
        return;
      }
      if (resp.statusCode() != 200) return;

      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (!obj.has("ok") || !obj.get("ok").getAsBoolean()) return;

      if (obj.has("verified") && obj.get("verified").isJsonArray()) {
        for (JsonElement el : obj.getAsJsonArray("verified")) {
          if (!el.isJsonObject()) continue;
          JsonObject profile = el.getAsJsonObject();
          String mName = profile.has("minecraftName") && !profile.get("minecraftName").isJsonNull()
              ? profile.get("minecraftName").getAsString() : "";
          String mUuid = profile.has("minecraftUuid") && !profile.get("minecraftUuid").isJsonNull()
              ? profile.get("minecraftUuid").getAsString() : "";
          UUID targetId = uuidStrToUuid.get(mUuid.toLowerCase(Locale.ROOT));
          if (targetId == null) targetId = nameToUuid.get(mName.toLowerCase(Locale.ROOT));
          if (targetId == null) continue;

          Player p = getServer().getPlayer(targetId);
          if (p == null || !p.isOnline()) continue;

          String dUser = profile.has("discordUsername") && !profile.get("discordUsername").isJsonNull()
              ? profile.get("discordUsername").getAsString() : "Discord";
          String dNick = profile.has("discordSyncedNickname") && !profile.get("discordSyncedNickname").isJsonNull()
              ? profile.get("discordSyncedNickname").getAsString() : "";

          handleVerifiedSuccess(p, dUser, dNick);
        }
      }
    } catch (Exception ex) {
      getLogger().fine("Batch poll error: " + ex.getMessage());
    } finally {
      pollInFlight.set(false);
    }
  }

  private void handleVerifiedSuccess(Player p, String dUser, String dNick) {
    pendingPlayers.remove(p.getUniqueId());
    fastBurstUntil.remove(p.getUniqueId());
    verifiedPlayers.add(p.getUniqueId());
    markPlayerCachedVerified(p.getName(), p.getUniqueId());

    getServer().getScheduler().runTask(this, () -> {
      if (!p.isOnline()) return;
      String verifiedMsg = effVerifiedMessage()
          .replace("{DISCORD}", dUser)
          .replace("{PLAYER}", p.getName())
          .replace("{NICKNAME}", dNick.isEmpty() ? "@" + dUser : dNick);
      p.showTitle(Title.title(
          mm.deserialize("<green><bold>VERIFIED!</bold></green>"),
          mm.deserialize("<white>Linked to Discord <aqua>@" + mm.escapeTags(dUser) + "</aqua>"),
          Title.Times.times(Duration.ofMillis(200), Duration.ofSeconds(4), Duration.ofMillis(600))));
      if (effEnableSounds()) {
        p.playSound(p.getLocation(), Sound.ENTITY_PLAYER_LEVELUP, 1f, 1.15f);
      }
      p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>" + mm.escapeTags(verifiedMsg)));
      if (!dNick.isEmpty()) {
        p.sendMessage(mm.deserialize("<gray>Discord nickname synced to: <yellow>" + mm.escapeTags(dNick)));
      }
      runRewardCommandsOnce(p, dUser, dNick);
    });
  }

  private void startResyncTask() {
    if (resyncTask != null) {
      resyncTask.cancel();
      resyncTask = null;
    }
    if (resyncIntervalSeconds <= 0) return;
    long ticks = resyncIntervalSeconds * 20L;
    resyncTask = getServer().getScheduler().runTaskTimerAsynchronously(this, () -> {
      resyncVerifiedPlayersAsync(null);
    }, 60L, ticks);
  }

  private void resyncVerifiedPlayersAsync(CommandSender notifyTarget) {
    getServer().getScheduler().runTask(this, () -> {
      JsonArray roster = new JsonArray();
      for (Player online : Bukkit.getOnlinePlayers()) {
        String lowerName = online.getName().toLowerCase(Locale.ROOT);
        String uuidStr = online.getUniqueId().toString().toLowerCase(Locale.ROOT);
        boolean isVerifiedLocally =
            verifiedPlayers.contains(online.getUniqueId())
            || cachedVerifiedNames.contains(lowerName)
            || cachedVerifiedUuids.contains(uuidStr);
        String edition = (!bedrockPrefix.isEmpty() && online.getName().startsWith(bedrockPrefix)) ? "bedrock" : "java";
        JsonObject row = new JsonObject();
        row.addProperty("minecraftName", online.getName());
        row.addProperty("minecraftUuid", online.getUniqueId().toString());
        row.addProperty("edition", edition);
        row.addProperty("verifiedLocally", isVerifiedLocally);
        roster.add(row);
      }

      JsonObject payload = new JsonObject();
      payload.add("players", roster);
      String jsonBody = payload.toString();

      getServer().getScheduler().runTaskAsynchronously(this, () -> {
        try {
          HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/resync"))
              .timeout(Duration.ofSeconds(requestTimeoutSeconds))
              .header("Content-Type", "application/json")
              .header("Authorization", "Bearer " + apiSecret)
              .POST(HttpRequest.BodyPublishers.ofString(jsonBody))
              .build();
          HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
          if (resp.statusCode() != 200) {
            getLogger().warning("Verified user resync returned HTTP " + resp.statusCode());
            if (notifyTarget != null) {
              getServer().getScheduler().runTask(this, () ->
                  notifyTarget.sendMessage(mm.deserialize("<red>[VERIFY] Server user resync failed (HTTP " + resp.statusCode() + ").")));
            }
            return;
          }
          JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
          if (!obj.has("ok") || !obj.get("ok").getAsBoolean()) return;

          Set<String> freshNames = new HashSet<>();
          Set<String> freshUuids = new HashSet<>();
          Set<String> revokedLower = new HashSet<>();

          if (obj.has("verifiedNames") && obj.get("verifiedNames").isJsonArray()) {
            for (JsonElement el : obj.getAsJsonArray("verifiedNames")) {
              String n = el.getAsString().trim().toLowerCase(Locale.ROOT);
              if (!n.isEmpty()) freshNames.add(n);
            }
          }
          if (obj.has("verifiedUuids") && obj.get("verifiedUuids").isJsonArray()) {
            for (JsonElement el : obj.getAsJsonArray("verifiedUuids")) {
              String u = el.getAsString().trim().toLowerCase(Locale.ROOT);
              if (!u.isEmpty()) freshUuids.add(u);
            }
          }
          if (obj.has("revokedNames") && obj.get("revokedNames").isJsonArray()) {
            for (JsonElement el : obj.getAsJsonArray("revokedNames")) {
              String r = el.getAsString().trim().toLowerCase(Locale.ROOT);
              if (!r.isEmpty()) revokedLower.add(r);
            }
          }

          cachedVerifiedNames.clear();
          cachedVerifiedNames.addAll(freshNames);
          cachedVerifiedUuids.clear();
          cachedVerifiedUuids.addAll(freshUuids);
          saveVerifiedCache();

          int syncedTotal = freshNames.size();
          int revokedCount = revokedLower.size();

          getServer().getScheduler().runTask(this, () -> {
            for (Player online : Bukkit.getOnlinePlayers()) {
              String lowerName = online.getName().toLowerCase(Locale.ROOT);
              String uuidStr = online.getUniqueId().toString().toLowerCase(Locale.ROOT);
              if (freshNames.contains(lowerName) || freshUuids.contains(uuidStr)) {
                pendingPlayers.remove(online.getUniqueId());
                verifiedPlayers.add(online.getUniqueId());
              } else {
                boolean wasLocallyVerified = verifiedPlayers.remove(online.getUniqueId());
                if (wasLocallyVerified || revokedLower.contains(lowerName)) {
                  online.sendMessage(mm.deserialize("<red>[VERIFY] Your account verification was reset by an admin. Run <yellow>/" + commandName + "</yellow> to re-link."));
                }
              }
            }
            if (notifyTarget != null) {
              notifyTarget.sendMessage(mm.deserialize("<green>[VERIFY] Resynced <yellow>" + syncedTotal + "</yellow> verified player(s) from website cloud" + (revokedCount > 0 ? " (revoked " + revokedCount + " online)." : ".")));
            }
          });
        } catch (Exception ex) {
          getLogger().warning("Verified user resync error: " + ex.getMessage());
        }
      });
    });
  }

  private void startLeaderboardTask() {
    if (leaderboardTask != null) {
      leaderboardTask.cancel();
      leaderboardTask = null;
    }
    int intervalSec = effLeaderboardIntervalSeconds();
    if (!effLeaderboardEnabled() || intervalSec <= 0) return;
    long ticks = intervalSec * 20L;
    leaderboardTask = getServer().getScheduler().runTaskTimerAsynchronously(this, () -> {
      syncLeaderboardAsync(null, false);
    }, 100L, ticks);
  }

  private void syncLeaderboardAsync(CommandSender notifyTarget, boolean forceReset) {
    if (forceReset) {
      leaderboard404Suppressed = false;
    }
    if ((!forceReset && !effLeaderboardEnabled()) || leaderboard404Suppressed) {
      if (notifyTarget != null) {
        notifyTarget.sendMessage(mm.deserialize("<yellow>[VERIFY] Leaderboard sync is disabled in config."));
      }
      return;
    }
    if (!leaderboardSyncInFlight.compareAndSet(false, true)) {
      if (notifyTarget != null) {
        notifyTarget.sendMessage(mm.deserialize("<yellow>[VERIFY] A full leaderboard sync is already running..."));
      }
      return;
    }

    // Snapshot full server player stats safely on the main thread before batching HTTP uploads
    getServer().getScheduler().runTask(this, () -> {
      try {
        int maxPlayers = effLeaderboardMaxPlayers(); // 0 = Full server roster
        String balPh = effLbPlaceholder(remoteLbBalancePlaceholder, lbBalancePlaceholder);
        String bldPh = effLbPlaceholder(remoteLbBuildsPlaceholder, lbBuildsPlaceholder);
        String evtPh = effLbPlaceholder(remoteLbEventsPlaceholder, lbEventsPlaceholder);
        String clnPh = effLbPlaceholder(remoteLbClanPlaceholder, lbClanPlaceholder);

        List<OfflinePlayer> candidates = new ArrayList<>(Bukkit.getOnlinePlayers());
        OfflinePlayer[] offline = Bukkit.getOfflinePlayers();
        Arrays.sort(offline, Comparator.comparingLong(OfflinePlayer::getLastSeen).reversed());
        Collections.addAll(candidates, offline);

        List<JsonObject> collected = new ArrayList<>();
        Set<UUID> seen = new HashSet<>();

        for (OfflinePlayer op : candidates) {
          if (maxPlayers > 0 && collected.size() >= maxPlayers) break;
          if (op.getUniqueId() == null || !seen.add(op.getUniqueId())) continue;
          String name = op.getName();
          if (name == null || name.isBlank()) continue;

          int playTicks = 0;
          int kills = 0;
          try {
            playTicks = Math.max(0, op.getStatistic(Statistic.PLAY_ONE_MINUTE));
          } catch (Exception ignored) {}
          try {
            kills = Math.max(0, op.getStatistic(Statistic.PLAYER_KILLS));
          } catch (Exception ignored) {}

          double playtimeHours = Math.round((playTicks / 72000.0) * 10.0) / 10.0;

          double balance = resolvePapiNumber(op, balPh);
          if (balance < 0) balance = resolveVaultBalance(op);

          double builds = resolvePapiNumber(op, bldPh);
          if (builds < 0 && collectBuildsFromBlocks) {
            long placedSum = 0L;
            for (Material mat : BUILD_STAT_MATERIALS) {
              try {
                placedSum += Math.max(0, op.getStatistic(Statistic.USE_ITEM, mat));
              } catch (Exception ignored) {}
            }
            if (placedSum > 0) builds = (double) placedSum;
          }

          double events = resolvePapiNumber(op, evtPh);
          String clan = resolvePapiText(op, clnPh);

          boolean hasAnyStat = playtimeHours > 0 || kills > 0 || balance > 0 || builds > 0 || events > 0;
          if (!hasAnyStat) continue;

          JsonObject row = new JsonObject();
          row.addProperty("ign", name);
          row.addProperty("playtimeHours", playtimeHours);
          row.addProperty("kills", kills);
          if (balance >= 0) row.addProperty("balance", balance);
          if (builds >= 0) row.addProperty("builds", builds);
          if (events >= 0) row.addProperty("events", events);
          if (!clan.isEmpty()) row.addProperty("clan", clan);
          collected.add(row);
        }

        if (collected.isEmpty()) {
          leaderboardSyncInFlight.set(false);
          if (notifyTarget != null) {
            notifyTarget.sendMessage(mm.deserialize("<yellow>[VERIFY] No player stats available to sync yet."));
          }
          return;
        }

        String serverTitle = leaderboardServerName != null && !leaderboardServerName.isBlank()
            ? leaderboardServerName
            : getServer().getName();
        int batchSize = Math.max(25, leaderboardBatchSize);
        int totalBatches = Math.max(1, (int) Math.ceil(collected.size() / (double) batchSize));
        int totalPlayersCount = collected.size();

        getServer().getScheduler().runTaskAsynchronously(this, () -> {
          try {
            int syncedEntriesTotal = 0;
            for (int b = 0; b < totalBatches; b++) {
              int from = b * batchSize;
              int to = Math.min(totalPlayersCount, from + batchSize);
              JsonArray chunk = new JsonArray();
              for (int i = from; i < to; i++) {
                chunk.add(collected.get(i));
              }

              JsonObject payload = new JsonObject();
              payload.addProperty("mode", b == 0 ? "replace" : "merge");
              payload.addProperty("replaceAll", b == 0);
              payload.addProperty("batchIndex", b);
              payload.addProperty("batchTotal", totalBatches);
              if (serverTitle != null && !serverTitle.isBlank()) {
                payload.addProperty("serverName", serverTitle);
              }
              payload.add("entries", chunk);

              HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/leaderboard"))
                  .timeout(Duration.ofSeconds(Math.max(8, requestTimeoutSeconds)))
                  .header("Content-Type", "application/json")
                  .header("Authorization", "Bearer " + apiSecret)
                  .POST(HttpRequest.BodyPublishers.ofString(payload.toString()))
                  .build();
              HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
              if (resp.statusCode() == 404) {
                leaderboard404Suppressed = true;
                getLogger().warning("POST /api/minecraft/leaderboard -> HTTP 404 (suppressing until /" + commandName + " sync).");
                if (notifyTarget != null) {
                  getServer().getScheduler().runTask(this, () ->
                      notifyTarget.sendMessage(mm.deserialize("<red>[VERIFY] Leaderboard API returned HTTP 404. Update the website and run /" + commandName + " leaderboard.")));
                }
                return;
              }
              if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                getLogger().warning("Leaderboard batch " + (b + 1) + "/" + totalBatches + " returned HTTP " + resp.statusCode());
                if (notifyTarget != null) {
                  int status = resp.statusCode();
                  getServer().getScheduler().runTask(this, () ->
                      notifyTarget.sendMessage(mm.deserialize("<red>[VERIFY] Leaderboard sync failed on batch (HTTP " + status + ").")));
                }
                return;
              }
              try {
                JsonObject resJson = JsonParser.parseString(resp.body()).getAsJsonObject();
                if (resJson.has("count")) syncedEntriesTotal = resJson.get("count").getAsInt();
              } catch (Exception ignored) {}
              if (b + 1 < totalBatches) {
                Thread.sleep(50L);
              }
            }

            lastSyncedLeaderboardPlayers = totalPlayersCount;
            final int finalEntries = syncedEntriesTotal;
            if (notifyTarget != null) {
              getServer().getScheduler().runTask(this, () ->
                  notifyTarget.sendMessage(mm.deserialize("<green>[VERIFY] Full leaderboard synced: <yellow>" + totalPlayersCount + "</yellow> players (<aqua>" + finalEntries + "</aqua> stat entries across " + totalBatches + " batch" + (totalBatches == 1 ? "" : "es") + ").")));
            }
          } catch (Exception ex) {
            getLogger().warning("Leaderboard sync error: " + ex.getMessage());
          } finally {
            leaderboardSyncInFlight.set(false);
          }
        });
      } catch (Throwable ex) {
        leaderboardSyncInFlight.set(false);
        getLogger().warning("Leaderboard snapshot error: " + ex.getMessage());
      }
    });
  }

  private void syncRemoteConfigAsync(CommandSender notifyTarget) {
    getServer().getScheduler().runTaskAsynchronously(this, () -> {
      try {
        HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/config"))
            .timeout(Duration.ofSeconds(requestTimeoutSeconds))
            .header("Authorization", "Bearer " + apiSecret)
            .GET().build();
        HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() != 200) {
          getLogger().warning("Remote config sync returned HTTP " + resp.statusCode() + ". Check api-secret.");
          if (notifyTarget != null) {
            getServer().getScheduler().runTask(this, () ->
                notifyTarget.sendMessage(mm.deserialize("<red>[VERIFY] Config sync failed (HTTP " + resp.statusCode() + ").")));
          }
          return;
        }
        JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
        if (obj.has("ok") && obj.get("ok").getAsBoolean()) {
          if (obj.has("showTitleOnJoin")) remoteShowTitleOnJoin = obj.get("showTitleOnJoin").getAsBoolean();
          if (obj.has("enableSounds")) remoteEnableSounds = obj.get("enableSounds").getAsBoolean();
          if (obj.has("allowRelink")) remoteAllowRelink = obj.get("allowRelink").getAsBoolean();
          if (obj.has("requireVerifyForChat")) remoteRequireChat = obj.get("requireVerifyForChat").getAsBoolean();
          if (obj.has("blockCommandsWhileUnverified")) remoteBlockCommands = obj.get("blockCommandsWhileUnverified").getAsBoolean();
          if (obj.has("customVerifiedMessage")) remoteVerifiedMsg = obj.get("customVerifiedMessage").getAsString();
          if (obj.has("customUnverifiedPrompt")) remoteUnverifiedPrompt = obj.get("customUnverifiedPrompt").getAsString();
          if (obj.has("discordNicknamePrefix")) remoteNicknamePrefix = obj.get("discordNicknamePrefix").getAsString();
          if (obj.has("verifyUrl")) remoteVerifyUrl = obj.get("verifyUrl").getAsString();
          if (obj.has("leaderboardSyncEnabled")) remoteLeaderboardEnabled = obj.get("leaderboardSyncEnabled").getAsBoolean();
          if (obj.has("leaderboardSyncIntervalSeconds") && obj.get("leaderboardSyncIntervalSeconds").isJsonPrimitive()) {
            int remInt = Math.max(15, Math.min(3600, obj.get("leaderboardSyncIntervalSeconds").getAsInt()));
            boolean changed = remoteLeaderboardInterval == null || remoteLeaderboardInterval != remInt;
            remoteLeaderboardInterval = remInt;
            if (respectRemoteConfig && changed) {
              getServer().getScheduler().runTask(this, this::startLeaderboardTask);
            }
          }
          if (obj.has("leaderboardMaxPlayers") && obj.get("leaderboardMaxPlayers").isJsonPrimitive()) {
            remoteLeaderboardMaxPlayers = Math.max(0, Math.min(5000, obj.get("leaderboardMaxPlayers").getAsInt()));
          }
          if (obj.has("leaderboardBalancePlaceholder")) remoteLbBalancePlaceholder = obj.get("leaderboardBalancePlaceholder").getAsString();
          if (obj.has("leaderboardBuildsPlaceholder")) remoteLbBuildsPlaceholder = obj.get("leaderboardBuildsPlaceholder").getAsString();
          if (obj.has("leaderboardEventsPlaceholder")) remoteLbEventsPlaceholder = obj.get("leaderboardEventsPlaceholder").getAsString();
          if (obj.has("leaderboardClanPlaceholder")) remoteLbClanPlaceholder = obj.get("leaderboardClanPlaceholder").getAsString();
          if (obj.has("allowedCommandsWhileUnverified") && obj.get("allowedCommandsWhileUnverified").isJsonArray()) {
            Set<String> set = new HashSet<>();
            for (JsonElement el : obj.getAsJsonArray("allowedCommandsWhileUnverified")) {
              set.add(el.getAsString().trim().replaceFirst("^/", "").toLowerCase(Locale.ROOT));
            }
            remoteAllowedCommands = set;
          }
          if (obj.has("verifiedRewardCommands") && obj.get("verifiedRewardCommands").isJsonArray()) {
            List<String> list = new ArrayList<>();
            for (JsonElement el : obj.getAsJsonArray("verifiedRewardCommands")) {
              String line = el.getAsString().trim().replaceFirst("^/", "");
              if (!line.isEmpty()) list.add(line);
            }
            remoteRewardCommands = list;
          }
          if (obj.has("pollIntervalSeconds") && obj.get("pollIntervalSeconds").isJsonPrimitive()) {
            int remotePoll = Math.max(0, Math.min(300, obj.get("pollIntervalSeconds").getAsInt()));
            if (respectRemoteConfig && remotePoll != pollIntervalSeconds) {
              pollIntervalSeconds = remotePoll;
              getServer().getScheduler().runTask(this, this::startPollingTask);
            }
          }
        }
        if (notifyTarget != null) {
          getServer().getScheduler().runTask(this, () ->
              notifyTarget.sendMessage(mm.deserialize("<green>[VERIFY] Reloaded config.yml & synced live settings from portal.")));
        }
      } catch (Exception ex) {
        getLogger().warning("Remote config sync error: " + ex.getMessage());
      }
    });
  }

  @EventHandler
  public void onJoin(PlayerJoinEvent e) {
    Player p = e.getPlayer();
    pendingPlayers.remove(p.getUniqueId());
    fastBurstUntil.remove(p.getUniqueId());
    String uuidLower = p.getUniqueId().toString().toLowerCase(Locale.ROOT);
    String nameLower = p.getName().toLowerCase(Locale.ROOT);
    if (cachedVerifiedUuids.contains(uuidLower) || cachedVerifiedNames.contains(nameLower)) {
      verifiedPlayers.add(p.getUniqueId());
    } else {
      verifiedPlayers.remove(p.getUniqueId());
    }
    long delayTicks = Math.max(1L, joinDelaySeconds * 20L);
    boolean shouldRequest = effShowTitleOnJoin() || effRequireChat() || effBlockCommands() || verifiedPlayers.contains(p.getUniqueId());
    if (!shouldRequest) return;
    getServer().getScheduler().runTaskLaterAsynchronously(this, () -> {
      if (p.isOnline()) requestCode(p, false, false, effShowTitleOnJoin());
    }, delayTicks);
  }

  @EventHandler
  public void onQuit(PlayerQuitEvent e) {
    pendingPlayers.remove(e.getPlayer().getUniqueId());
    fastBurstUntil.remove(e.getPlayer().getUniqueId());
    verifiedPlayers.remove(e.getPlayer().getUniqueId());
  }

  @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
  public void onAsyncChat(AsyncChatEvent e) {
    if (!effRequireChat()) return;
    Player p = e.getPlayer();
    if (verifiedPlayers.contains(p.getUniqueId()) || p.hasPermission("tamilulagam.verify.bypass")) return;
    e.setCancelled(true);
    String formatted = msgChatBlocked
        .replace("{CMD}", commandName)
        .replace("{URL}", effVerifyUrl());
    p.sendMessage(mm.deserialize(formatted));
  }

  @EventHandler(priority = EventPriority.HIGHEST, ignoreCancelled = true)
  public void onCommandPreprocess(PlayerCommandPreprocessEvent e) {
    if (!effBlockCommands()) return;
    Player p = e.getPlayer();
    if (verifiedPlayers.contains(p.getUniqueId()) || p.hasPermission("tamilulagam.verify.bypass")) return;
    String raw = e.getMessage().trim();
    if (!raw.startsWith("/")) return;
    String baseCmd = raw.substring(1).split("\\\\s+")[0].toLowerCase(Locale.ROOT);
    int colonIdx = baseCmd.indexOf(':');
    if (colonIdx >= 0 && colonIdx + 1 < baseCmd.length()) {
      baseCmd = baseCmd.substring(colonIdx + 1);
    }
    if (!effAllowedCommands().contains(baseCmd)) {
      e.setCancelled(true);
      String formatted = msgCommandBlocked
          .replace("{CMD}", commandName)
          .replace("{URL}", effVerifyUrl());
      p.sendMessage(mm.deserialize(formatted));
    }
  }

  @Override
  public boolean onCommand(CommandSender sender, Command cmd, String label, String[] args) {
    String sub = args.length > 0 ? args[0].toLowerCase(Locale.ROOT) : "";
    if (sub.equals("reload") || sub.equals("sync")) {
      if (!sender.hasPermission("tamilulagam.verify.admin")) {
        sender.sendMessage(mm.deserialize("<red>You do not have permission to reload verification config."));
        return true;
      }
      loadLocalConfig();
      setupOptionalIntegrations();
      startPollingTask();
      startResyncTask();
      startLeaderboardTask();
      syncRemoteConfigAsync(sender);
      resyncVerifiedPlayersAsync(sender);
      syncLeaderboardAsync(sender, true);
      return true;
    }

    if (sub.equals("leaderboard") || sub.equals("lb")) {
      if (!sender.hasPermission("tamilulagam.verify.admin")) {
        sender.sendMessage(mm.deserialize("<red>You do not have permission to push leaderboard stats."));
        return true;
      }
      sender.sendMessage(mm.deserialize("<gray>[VERIFY] <white>Gathering full server leaderboard & pushing to portal..."));
      syncLeaderboardAsync(sender, true);
      return true;
    }

    if (sub.equals("info")) {
      if (!sender.hasPermission("tamilulagam.verify.admin")) {
        sender.sendMessage(mm.deserialize("<red>You do not have permission to view plugin diagnostics."));
        return true;
      }
      sender.sendMessage(mm.deserialize("<green><bold>TamilUlagamVerify v${PLUGIN_VERSION}</bold>"));
      sender.sendMessage(mm.deserialize("<gray>API Base: <white>" + mm.escapeTags(apiBase)));
      sender.sendMessage(mm.deserialize("<gray>Join Title: <white>" + effShowTitleOnJoin() + " <gray>| Sounds: <white>" + effEnableSounds()));
      sender.sendMessage(mm.deserialize("<gray>Chat Lock: <white>" + effRequireChat() + " <gray>| Cmd Lock: <white>" + effBlockCommands()));
      sender.sendMessage(mm.deserialize("<gray>Vault Eco: <white>" + (vaultEconomy != null) + " <gray>| PlaceholderAPI: <white>" + (papiSetPlaceholdersMethod != null)));
      sender.sendMessage(mm.deserialize("<gray>Leaderboard Sync: <white>" + effLeaderboardEnabled() + " <gray>(Max: <white>" + (effLeaderboardMaxPlayers() == 0 ? "ALL" : effLeaderboardMaxPlayers()) + "<gray>, Last: <white>" + lastSyncedLeaderboardPlayers + "<gray>)"));
      sender.sendMessage(mm.deserialize("<gray>Prefix: <white>" + mm.escapeTags(remoteNicknamePrefix != null ? remoteNicknamePrefix : "n/a") + " <gray>| Rewards: <white>" + effRewardCommands().size()));
      return true;
    }

    if (!(sender instanceof Player p)) {
      sender.sendMessage("Usage from console: /" + commandName + " [reload|sync|leaderboard|info]");
      return true;
    }

    if (sub.equals("help") || sub.equals("?")) {
      p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Usage: <yellow>/" + commandName + " <gray>[check|relink|help]"));
      return true;
    }

    if (sub.equals("check") || sub.equals("status")) {
      p.sendActionBar(mm.deserialize("<gray>[VERIFY] <white>Checking status..."));
      getServer().getScheduler().runTaskAsynchronously(this, () -> checkPlayerStatus(p, true));
      return true;
    }

    boolean forceNew = sub.equals("new") || sub.equals("relink");
    if (forceNew && !effAllowRelink()) {
      p.sendMessage(mm.deserialize("<red>[VERIFY] Re-linking is currently disabled by server staff."));
      return true;
    }
    p.sendActionBar(mm.deserialize("<gray>[VERIFY] <white>Contacting verification portal..."));
    getServer().getScheduler().runTaskAsynchronously(this, () -> requestCode(p, forceNew, true, true));
    return true;
  }

  @Override
  public List<String> onTabComplete(CommandSender sender, Command cmd, String alias, String[] args) {
    if (args.length != 1) return List.of();
    List<String> opts = new ArrayList<>(List.of("check", "help"));
    if (effAllowRelink()) opts.add("relink");
    if (sender.hasPermission("tamilulagam.verify.admin")) {
      opts.add("sync");
      opts.add("leaderboard");
      opts.add("reload");
      opts.add("info");
    }
    String prefix = args[0].toLowerCase(Locale.ROOT);
    return opts.stream().filter(o -> o.startsWith(prefix)).toList();
  }

  private void runRewardCommandsOnce(Player p, String discordUser, String syncedNick) {
    String key = p.getUniqueId().toString();
    if (rewardedUuids.contains(key)) return;
    List<String> cmds = effRewardCommands();
    if (cmds.isEmpty()) return;
    rewardedUuids.add(key);
    saveRewardsData();
    String safeNick = syncedNick == null || syncedNick.isBlank() ? "@" + discordUser : syncedNick;
    for (String rawCmd : cmds) {
      String resolved = rawCmd
          .replace("{PLAYER}", p.getName())
          .replace("{DISCORD}", discordUser)
          .replace("{NICKNAME}", safeNick);
      Bukkit.dispatchCommand(Bukkit.getConsoleSender(), resolved);
    }
  }

  private void requestCode(Player p, boolean forceNew, boolean notifyAlready, boolean showTitle) {
    try {
      String edition = (!bedrockPrefix.isEmpty() && p.getName().startsWith(bedrockPrefix)) ? "bedrock" : "java";
      JsonObject body = new JsonObject();
      body.addProperty("minecraftName", p.getName());
      body.addProperty("minecraftUuid", p.getUniqueId().toString());
      body.addProperty("edition", edition);
      body.addProperty("forceNew", forceNew);

      HttpRequest req = HttpRequest.newBuilder(URI.create(apiBase + "/api/minecraft/code"))
          .timeout(Duration.ofSeconds(requestTimeoutSeconds))
          .header("Content-Type", "application/json")
          .header("Authorization", "Bearer " + apiSecret)
          .POST(HttpRequest.BodyPublishers.ofString(body.toString()))
          .build();

      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      if (resp.statusCode() != 200) {
        if (resp.statusCode() == 401) {
          getLogger().warning("API returned 401 Unauthorized. Check api-secret in config.yml!");
        }
        if (notifyAlready) {
          getServer().getScheduler().runTask(this, () -> p.sendMessage(
              mm.deserialize("<red>[VERIFY] Verification portal returned HTTP " + resp.statusCode() + ".")));
        }
        return;
      }

      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (!obj.has("ok") || !obj.get("ok").getAsBoolean()) return;

      if (obj.has("alreadyVerified") && obj.get("alreadyVerified").getAsBoolean()) {
        pendingPlayers.remove(p.getUniqueId());
        verifiedPlayers.add(p.getUniqueId());
        markPlayerCachedVerified(p.getName(), p.getUniqueId());
        if (notifyAlready) {
          JsonObject profile = obj.has("profile") && obj.get("profile").isJsonObject()
              ? obj.getAsJsonObject("profile") : null;
          String dUser = profile != null && profile.has("discordUsername")
              ? profile.get("discordUsername").getAsString() : "Discord";
          String dNick = profile != null && profile.has("discordSyncedNickname") && !profile.get("discordSyncedNickname").isJsonNull()
              ? profile.get("discordSyncedNickname").getAsString() : "";
          getServer().getScheduler().runTask(this, () -> {
            if (!p.isOnline()) return;
            p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Already linked with Discord <aqua>@" + mm.escapeTags(dUser) + "</aqua>."));
            if (!dNick.isEmpty()) {
              p.sendMessage(mm.deserialize("<gray>Discord Nickname: <yellow>" + mm.escapeTags(dNick)));
            }
            if (effAllowRelink()) {
              p.sendMessage(mm.deserialize("<gray>Run <yellow>/" + commandName + " relink</yellow> to link another Discord account."));
            }
          });
        }
        return;
      }

      JsonObject grad = obj.getAsJsonObject("titleGradient");
      Component title = mm.deserialize(grad.get("miniMessageTitle").getAsString());
      Component subtitle = mm.deserialize(grad.get("miniMessageSubtitle").getAsString());
      String directUrl = obj.get("directVerifyUrl").getAsString();
      String code = obj.get("code").getAsString();
      int ttlMin = obj.has("codeTtlMinutes") ? obj.get("codeTtlMinutes").getAsInt() : ${cfg.codeTtlMinutes};

      pendingPlayers.add(p.getUniqueId());
      fastBurstUntil.put(p.getUniqueId(), System.currentTimeMillis() + 90_000L);
      verifiedPlayers.remove(p.getUniqueId());
      unmarkPlayerCachedVerified(p.getName(), p.getUniqueId());
      if (!showTitle) return;

      getServer().getScheduler().runTask(this, () -> {
        if (!p.isOnline()) return;
        p.showTitle(Title.title(title, subtitle,
            Title.Times.times(Duration.ofMillis(400), Duration.ofSeconds(8), Duration.ofSeconds(1))));
        if (effEnableSounds()) {
          p.playSound(p.getLocation(), Sound.BLOCK_NOTE_BLOCK_CHIME, 1f, 1.2f);
        }
        String shortUrl = obj.has("verifyUrl") ? obj.get("verifyUrl").getAsString() : directUrl;
        Component linkBtn = mm.deserialize("<aqua><underlined>[Click Here to Verify with Discord]</underlined></aqua>")
            .clickEvent(ClickEvent.openUrl(directUrl))
            .hoverEvent(HoverEvent.showText(mm.deserialize("<green>Click to open " + mm.escapeTags(shortUrl) + " with code " + mm.escapeTags(code))));
        p.sendMessage(mm.deserialize("<green><bold>[VERIFY]</bold> <white>Code: <yellow><bold>" + mm.escapeTags(code) + "</bold> <gray>(" + ttlMin + " min) ")
            .append(linkBtn));
        String prompt = effPromptMessage()
            .replace("{URL}", shortUrl)
            .replace("{CODE}", code);
        p.sendMessage(mm.deserialize("<gray>" + mm.escapeTags(prompt)));
      });
    } catch (Exception ex) {
      getLogger().warning("Code request failed for " + p.getName() + ": " + ex.getMessage());
    }
  }

  private void checkPlayerStatus(Player p, boolean notifyIfPending) {
    try {
      String qPlayer = URLEncoder.encode(p.getName(), StandardCharsets.UTF_8);
      String qUuid = URLEncoder.encode(p.getUniqueId().toString(), StandardCharsets.UTF_8);
      HttpRequest req = HttpRequest.newBuilder(
              URI.create(apiBase + "/api/minecraft/status?player=" + qPlayer + "&uuid=" + qUuid))
          .timeout(Duration.ofSeconds(requestTimeoutSeconds))
          .header("Authorization", "Bearer " + apiSecret)
          .GET().build();
      HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString());
      if (resp.statusCode() != 200) return;

      JsonObject obj = JsonParser.parseString(resp.body()).getAsJsonObject();
      if (obj.has("verified") && obj.get("verified").getAsBoolean()) {
        JsonObject profile = obj.getAsJsonObject("profile");
        String dUser = profile != null && profile.has("discordUsername")
            ? profile.get("discordUsername").getAsString() : "Discord";
        String dNick = profile != null && profile.has("discordSyncedNickname") && !profile.get("discordSyncedNickname").isJsonNull()
            ? profile.get("discordSyncedNickname").getAsString() : "";
        handleVerifiedSuccess(p, dUser, dNick);
      } else {
        verifiedPlayers.remove(p.getUniqueId());
        unmarkPlayerCachedVerified(p.getName(), p.getUniqueId());
        if (notifyIfPending) {
          getServer().getScheduler().runTask(this, () -> {
            if (!p.isOnline()) return;
            p.sendMessage(mm.deserialize("<red>Not verified yet! Open <aqua>" + mm.escapeTags(effVerifyUrl()) + "</aqua> or run <yellow>/" + commandName + "</yellow>."));
          });
        }
      }
    } catch (Exception ex) {
      getLogger().warning("Status check failed for " + p.getName() + ": " + ex.getMessage());
    }
  }
}`;
}

export function buildConfigYml(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): string {
  const includeSecret = options?.includeSecret !== false;
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const apiSecret = getEffectiveSecret(cfg, includeSecret);
  const cleanCmd = sanitizeCommandName(cfg.serverCommandHint);
  const allowedCmds = sanitizeAllowedCommands(cfg.allowedCommandsWhileUnverified);
  const rewardCmds = sanitizeRewardCommands(cfg.verifiedRewardCommands);

  const allowedYaml =
    allowedCmds.length > 0
      ? allowedCmds.map((c) => `    - "${escapeYamlDoubleQuoted(c)}"`).join('\n')
      : `    []`;

  const rewardsYaml =
    rewardCmds.length > 0
      ? rewardCmds.map((c) => `  - "${escapeYamlDoubleQuoted(c)}"`).join('\n')
      : `  # - "lp user {PLAYER} parent add verified"\n  # - "give {PLAYER} diamond 3"\n  []`;

  return `# ================================================================
# Tamil Ulagam SMP — Paper Plugin Configuration (config.yml) v${PLUGIN_VERSION}
# Save to: plugins/TamilUlagamVerify/config.yml
# Automatically synced with Admin Panel -> QR & Verify
# ================================================================

api-base: "${escapeYamlDoubleQuoted(siteUrl)}"
api-secret: "${escapeYamlDoubleQuoted(apiSecret)}"

# Primary in-game command name (must match commands.<name> in plugin.yml)
command-name: "${escapeYamlDoubleQuoted(cleanCmd)}"

# Show RGB gradient verification title automatically when unverified players join
auto-title-on-join: ${cfg.showTitleOnJoin ? 'true' : 'false'}

# Pull live settings from ${escapeYamlDoubleQuoted(siteUrl)}/api/minecraft/config
respect-remote-config: ${cfg.respectRemoteConfig ? 'true' : 'false'}

# Seconds to wait after player join before showing title/requesting code (0-30)
join-delay-seconds: ${Math.max(0, Math.min(30, cfg.joinDelaySeconds ?? 1))}

# How often (seconds) to check online unverified players for completion (0 = off, default 3s fast response)
poll-interval-seconds: ${Math.max(0, Math.min(300, cfg.pollIntervalSeconds ?? 3))}

# How often (seconds) to bidirectionally resync verified-players.yml with website cloud (0 = off)
resync-interval-seconds: 120

# Play chime & level-up sound cues on code issue / verification complete
enable-sounds: ${cfg.enableSounds ? 'true' : 'false'}

# Allow already-verified players to run /${cleanCmd} relink
allow-relink: ${cfg.allowRelink ? 'true' : 'false'}

# Username prefix used by Geyser/Floodgate for Bedrock accounts
bedrock-prefix: "${escapeYamlDoubleQuoted(cfg.bedrockPrefix || '.')}"

# HTTP client timeout in seconds
request-timeout-seconds: 5

# Periodic full server leaderboard sync (POST /api/minecraft/leaderboard)
# Set max-players: 0 to sync EVERY player who has ever joined the server
leaderboard-sync:
  enabled: ${cfg.leaderboardSyncEnabled !== false ? 'true' : 'false'}
  interval-seconds: ${Math.max(15, Math.min(3600, cfg.leaderboardSyncIntervalSeconds ?? 120))}
  max-players: ${Math.max(0, Math.min(5000, cfg.leaderboardMaxPlayers ?? 0))}
  batch-size: 150
  collect-builds-from-blocks: true
  server-name: ""
  placeholders:
    # Auto-detects Vault Economy if balance is blank; set any PlaceholderAPI placeholder below if desired
    balance: "${escapeYamlDoubleQuoted(cfg.leaderboardBalancePlaceholder || '')}"
    builds: "${escapeYamlDoubleQuoted(cfg.leaderboardBuildsPlaceholder || '')}"
    events: "${escapeYamlDoubleQuoted(cfg.leaderboardEventsPlaceholder || '')}"
    clan: "${escapeYamlDoubleQuoted(cfg.leaderboardClanPlaceholder || '')}"

# Optional restrictions for players who have NOT verified yet
# Bypass permission: tamilulagam.verify.bypass
restrictions:
  require-verify-for-chat: ${cfg.requireVerifyForChat ? 'true' : 'false'}
  block-commands-while-unverified: ${cfg.blockCommandsWhileUnverified ? 'true' : 'false'}
  allowed-commands:
${allowedYaml}

# Console commands executed ONCE per newly verified player
# Placeholders: {PLAYER}, {DISCORD}, {NICKNAME}
verified-reward-commands:
${rewardsYaml}

# Customizable player-facing messages (supports MiniMessage tags)
messages:
  verified: "${escapeYamlDoubleQuoted(cfg.customVerifiedMessage || 'Account linked to Discord @{DISCORD}!')}"
  unverified-prompt: "${escapeYamlDoubleQuoted(cfg.customUnverifiedPrompt || 'Run /verify or open {URL} to link your Discord account.')}"
  chat-blocked: "<red>[VERIFY]</red> <white>Please verify your Discord account before chatting: <yellow>/{CMD}</yellow>"
  command-blocked: "<red>[VERIFY]</red> <white>Please verify your Discord account first using <yellow>/{CMD}</yellow>"`;
}

export function buildPluginYml(cfg: PluginBundleConfig): string {
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const cleanCmd = sanitizeCommandName(cfg.serverCommandHint);
  const aliases = getCommandAliases(cleanCmd);
  const aliasesYaml = aliases.length > 0 ? `\n    aliases: [${aliases.join(', ')}]` : '';

  return `# ================================================================
# Tamil Ulagam SMP — Paper Plugin Manifest (plugin.yml) v${PLUGIN_VERSION}
# Place inside: src/main/resources/plugin.yml
# ================================================================

name: TamilUlagamVerify
version: ${PLUGIN_VERSION}
main: in.tamilulagam.verify.TamilUlagamVerify
api-version: '1.21'
author: TamilUlagam
softdepend: [Vault, PlaceholderAPI]
description: Links Minecraft Java & Bedrock accounts with Discord via Tamil Ulagam SMP portal and syncs full server leaderboards.
website: ${siteUrl}/verify

commands:
  ${cleanCmd}:
    description: Verify your Minecraft account with Discord or sync full server leaderboards.
    usage: /${cleanCmd} [check|relink|leaderboard|reload|sync|info|help]${aliasesYaml}
    permission: tamilulagam.verify.use

permissions:
  tamilulagam.verify.use:
    description: Allows players to use /${cleanCmd}
    default: true
  tamilulagam.verify.admin:
    description: Allows reloading config.yml, pushing /${cleanCmd} leaderboard, viewing /${cleanCmd} info, and syncing remote settings
    default: op
  tamilulagam.verify.bypass:
    description: Bypasses unverified chat and command restrictions
    default: op`;
}

export function buildPomXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0"
         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">
  <modelVersion>4.0.0</modelVersion>

  <groupId>in.tamilulagam</groupId>
  <artifactId>TamilUlagamVerify</artifactId>
  <version>${PLUGIN_VERSION}</version>
  <packaging>jar</packaging>

  <properties>
    <java.version>21</java.version>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>

  <repositories>
    <repository>
      <id>papermc-repo</id>
      <url>https://repo.papermc.io/repository/maven-public/</url>
    </repository>
  </repositories>

  <dependencies>
    <dependency>
      <groupId>io.papermc.paper</groupId>
      <artifactId>paper-api</artifactId>
      <version>1.21.1-R0.1-SNAPSHOT</version>
      <scope>provided</scope>
    </dependency>
  </dependencies>

  <build>
    <finalName>TamilUlagamVerify-\${project.version}</finalName>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-compiler-plugin</artifactId>
        <version>3.13.0</version>
        <configuration>
          <source>\${java.version}</source>
          <target>\${java.version}</target>
          <release>\${java.version}</release>
        </configuration>
      </plugin>
    </plugins>
  </build>
</project>
`;
}

export function buildGradleFile(): string {
  return `plugins {
    id 'java'
}

group = 'in.tamilulagam'
version = '${PLUGIN_VERSION}'

repositories {
    mavenCentral()
    maven {
        name = 'papermc-repo'
        url = 'https://repo.papermc.io/repository/maven-public/'
    }
}

dependencies {
    compileOnly 'io.papermc.paper:paper-api:1.21.1-R0.1-SNAPSHOT'
}

java {
    toolchain.languageVersion = JavaLanguageVersion.of(21)
}

tasks.withType(JavaCompile).configureEach {
    options.encoding = 'UTF-8'
    options.release = 21
}

jar {
    archiveBaseName = 'TamilUlagamVerify'
}
`;
}

export function buildSettingsGradle(): string {
  return `rootProject.name = 'TamilUlagamVerify'\n`;
}

export function buildGitHubActionsWorkflow(): string {
  return `name: Build TamilUlagamVerify JAR

on:
  workflow_dispatch:
  push:
    branches: [main, master]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: maven
      - name: Compile Paper Plugin JAR
        run: mvn -B package --no-transfer-progress
      - name: Upload Compiled JAR
        uses: actions/upload-artifact@v4
        with:
          name: TamilUlagamVerify-v${PLUGIN_VERSION}
          path: target/TamilUlagamVerify-*.jar
`;
}

export function buildUserConfigJson(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): string {
  const includeSecret = options?.includeSecret !== false;
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const payload = {
    schemaVersion: PLUGIN_VERSION,
    portal: {
      apiBase: siteUrl,
      verifyUrl: `${siteUrl}/verify`,
      apiSecret: includeSecret ? getEffectiveSecret(cfg, true) : '[REDACTED — SET IN config.yml]',
    },
    command: {
      primary: `/${sanitizeCommandName(cfg.serverCommandHint)}`,
      aliases: getCommandAliases(sanitizeCommandName(cfg.serverCommandHint)).map((a) => `/${a}`),
      allowRelink: cfg.allowRelink,
      codeTtlMinutes: cfg.codeTtlMinutes,
    },
    discordSync: {
      autoNickname: cfg.discordAutoNickname,
      nicknamePrefix: cfg.discordNicknamePrefix,
      guildId: cfg.discordGuildId || '',
      verifiedRoleId: cfg.discordVerifiedRoleId || '',
      webhookAnnouncements: cfg.verifiedWebhookEnabled,
    },
    title: {
      showOnJoin: cfg.showTitleOnJoin,
      method: cfg.titleMethod,
      gradientStart: cfg.titleGradientStart,
      gradientEnd: cfg.titleGradientEnd,
      headline: cfg.titleHeadline,
      subtitleTemplate: cfg.titleSubtitleTemplate,
    },
    behavior: {
      bedrockPrefix: cfg.bedrockPrefix || '.',
      joinDelaySeconds: cfg.joinDelaySeconds,
      pollIntervalSeconds: cfg.pollIntervalSeconds,
      respectRemoteConfig: cfg.respectRemoteConfig,
      enableSounds: cfg.enableSounds,
      requireVerifyForChat: cfg.requireVerifyForChat,
      blockCommandsWhileUnverified: cfg.blockCommandsWhileUnverified,
      allowedCommandsWhileUnverified: sanitizeAllowedCommands(cfg.allowedCommandsWhileUnverified),
      verifiedRewardCommands: sanitizeRewardCommands(cfg.verifiedRewardCommands),
    },
    leaderboardSync: {
      enabled: cfg.leaderboardSyncEnabled !== false,
      intervalSeconds: Math.max(15, Math.min(3600, cfg.leaderboardSyncIntervalSeconds ?? 120)),
      maxPlayers: Math.max(0, Math.min(5000, cfg.leaderboardMaxPlayers ?? 0)),
      placeholders: {
        balance: cfg.leaderboardBalancePlaceholder || '',
        builds: cfg.leaderboardBuildsPlaceholder || '',
        events: cfg.leaderboardEventsPlaceholder || '',
        clan: cfg.leaderboardClanPlaceholder || '',
      },
    },
    messages: {
      verified: cfg.customVerifiedMessage,
      unverifiedPrompt: cfg.customUnverifiedPrompt,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function buildSetupReadme(cfg: PluginBundleConfig): string {
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const cleanCmd = sanitizeCommandName(cfg.serverCommandHint);
  return `# Tamil Ulagam SMP — Player Verification Plugin & Script Bundle (v${PLUGIN_VERSION})

This bundle links your **Paper / Purpur** (1.20.4–1.21.x) Minecraft server with **${siteUrl}/verify**, Discord OAuth2, automatic Discord nickname renaming (\`${cfg.discordNicknamePrefix}GameName\`), and optional verified roles & in-game rewards.

## What's Included
- \`src/main/java/in/tamilulagam/verify/TamilUlagamVerify.java\` — Complete Paper plugin source (v${PLUGIN_VERSION})
- \`src/main/resources/plugin.yml\` — Plugin manifest with \`/${cleanCmd}\` command & permissions
- \`src/main/resources/config.yml\` — Pre-configured server & user settings
- \`pom.xml\` — Maven build file (outputs \`target/TamilUlagamVerify-${PLUGIN_VERSION}.jar\`)
- \`build.gradle\` & \`settings.gradle\` — Gradle build alternative
- \`.github/workflows/build-jar.yml\` — 1-click cloud \`.jar\` build if Java/Maven isn't installed locally
- \`skript/tamilulagam-verify.sk\` — Drop-in Skript v${PLUGIN_VERSION} alternative (no Java compile needed)
- \`user-config/verify-user-config.json\` — Structured user config snapshot

## Option A — Build the Paper Plugin \`.jar\` (Maven)
\`\`\`bash
mvn -B package
\`\`\`
Upload \`target/TamilUlagamVerify-${PLUGIN_VERSION}.jar\` to your server's \`plugins/\` folder and restart.
Edit \`plugins/TamilUlagamVerify/config.yml\` anytime, then run \`/${cleanCmd} reload\`.

## Option B — Build the \`.jar\` Without Installing Java
1. Push this extracted folder to a **private** GitHub repository (if \`api-secret\` is included, keep the repo private!).
2. Open the **Actions** tab → run **Build TamilUlagamVerify JAR**.
3. Download \`TamilUlagamVerify-${PLUGIN_VERSION}.jar\` from the workflow artifacts.

## Option C — Instant Skript Drop-In (No Compile Required)
1. Install **Skript 2.7+**, **reqn**, and **SkJson** (or **SkBee**).
2. Copy \`skript/tamilulagam-verify.sk\` into \`plugins/Skript/scripts/\`.
3. Run \`/sk reload tamilulagam-verify\`.

## Discord OAuth & Bot Checklist
- Add \`${siteUrl}/auth/callback\` under **Discord Developer Portal → OAuth2 → Redirects**.
- Enable **Manage Nicknames** (and **Manage Roles** if assigning a Verified Role) for your Bot.
- Place your Bot's role **above** regular member roles in Discord Server Settings.

## Commands & Permissions
- \`/${cleanCmd}\` (\`tamilulagam.verify.use\`, default: true) — Get verification code & link
- \`/${cleanCmd} check\` — Check verification status immediately
- \`/${cleanCmd} relink\` — Issue a new code to switch Discord accounts (when enabled)
- \`/${cleanCmd} leaderboard\` (\`tamilulagam.verify.admin\`, default: op) — Gather full server stats (Playtime, Kills, Vault Balance, Builds, Events) & push immediately to \`/leaderboard\`
- \`/${cleanCmd} info\` (\`tamilulagam.verify.admin\`, default: op) — Show live config summary & Vault/PlaceholderAPI status
- \`/${cleanCmd} reload\` / \`/${cleanCmd} sync\` (\`tamilulagam.verify.admin\`, default: op) — Reload \`config.yml\`, pull Admin Panel settings & resync \`verified-players.yml\` + full leaderboard
- \`tamilulagam.verify.bypass\` (default: op) — Bypass optional chat/command verification locks
`;
}

export function buildPluginCurlCommands(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): string {
  const includeSecret = options?.includeSecret !== false;
  const siteUrl = normalizeBaseUrl(cfg.siteUrl);
  const apiSecret = getEffectiveSecret(cfg, includeSecret);
  return `# 1. Fetch live server & user config (title, TTL, prefix, sounds, locks, rewards, leaderboard sync)
curl -H "Authorization: Bearer ${apiSecret}" \\
  "${siteUrl}/api/minecraft/config"

# 2. Issue in-game verification code + RGB Title Gradient JSON on player join
curl -X POST "${siteUrl}/api/minecraft/code" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiSecret}" \\
  -d '{"minecraftName":"KarthikMC","minecraftUuid":"0000-uuid","edition":"java"}'

# 3. Check player link status & Discord synced nickname
curl -H "Authorization: Bearer ${apiSecret}" \\
  "${siteUrl}/api/minecraft/status?player=KarthikMC"

# 4. List all verified profiles synced with Discord
curl -H "Authorization: Bearer ${apiSecret}" \\
  "${siteUrl}/api/minecraft/profiles"

# 5. Push full Minecraft leaderboard snapshot (all 5 categories + chunked batch support)
curl -X POST "${siteUrl}/api/minecraft/leaderboard" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiSecret}" \\
  -d '{"mode":"replace","replaceAll":true,"batchIndex":0,"batchTotal":1,"serverName":"Tamil Ulagam SMP","entries":[{"ign":"KarthikMC","balance":25000,"playtimeHours":42.5,"kills":18,"builds":1450,"events":3,"clan":"Madurai"}]}'

# 6. Bidirectional resync verified player roster & UUIDs with the server (POST /api/minecraft/resync)
curl -X POST "${siteUrl}/api/minecraft/resync" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiSecret}" \\
  -d '{"players":[{"minecraftName":"KarthikMC","minecraftUuid":"0000-uuid","edition":"java","verifiedLocally":true}]}'

# 7. Fast batch poll pending online players (POST /api/minecraft/poll)
curl -X POST "${siteUrl}/api/minecraft/poll" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiSecret}" \\
  -d '{"players":[{"minecraftName":"KarthikMC","minecraftUuid":"0000-uuid","edition":"java","verifiedLocally":false}]}'`;
}

export function buildPluginBundleFiles(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): BundleFileEntry[] {
  const includeSecret = options?.includeSecret !== false;
  return [
    {
      path: 'README.md',
      content: buildSetupReadme(cfg),
    },
    {
      path: 'pom.xml',
      content: buildPomXml(),
    },
    {
      path: 'build.gradle',
      content: buildGradleFile(),
    },
    {
      path: 'settings.gradle',
      content: buildSettingsGradle(),
    },
    {
      path: 'src/main/java/in/tamilulagam/verify/TamilUlagamVerify.java',
      content: buildPaperPluginJava(cfg, { includeSecret }),
    },
    {
      path: 'src/main/resources/plugin.yml',
      content: buildPluginYml(cfg),
    },
    {
      path: 'src/main/resources/config.yml',
      content: buildConfigYml(cfg, { includeSecret }),
    },
    {
      path: 'skript/tamilulagam-verify.sk',
      content: buildVerificationSkript(cfg, { includeSecret }),
    },
    {
      path: 'user-config/verify-user-config.json',
      content: buildUserConfigJson(cfg, { includeSecret }),
    },
    {
      path: '.github/workflows/build-jar.yml',
      content: buildGitHubActionsWorkflow(),
    },
  ];
}

export function getSingleArtifact(
  cfg: PluginBundleConfig,
  artifact: PluginArtifactId,
  options?: { includeSecret?: boolean }
): { filename: string; content: string; mimeType: string } {
  const includeSecret = options?.includeSecret !== false;
  switch (artifact) {
    case 'skript':
      return {
        filename: 'tamilulagam-verify.sk',
        content: buildVerificationSkript(cfg, { includeSecret }),
        mimeType: 'text/plain;charset=utf-8',
      };
    case 'paper':
      return {
        filename: 'TamilUlagamVerify.java',
        content: buildPaperPluginJava(cfg, { includeSecret }),
        mimeType: 'text/x-java-source;charset=utf-8',
      };
    case 'config_yml':
      return {
        filename: 'config.yml',
        content: buildConfigYml(cfg, { includeSecret }),
        mimeType: 'text/yaml;charset=utf-8',
      };
    case 'plugin_yml':
      return {
        filename: 'plugin.yml',
        content: buildPluginYml(cfg),
        mimeType: 'text/yaml;charset=utf-8',
      };
    case 'pom_xml':
      return {
        filename: 'pom.xml',
        content: buildPomXml(),
        mimeType: 'application/xml;charset=utf-8',
      };
    case 'build_gradle':
      return {
        filename: 'build.gradle',
        content: buildGradleFile(),
        mimeType: 'text/plain;charset=utf-8',
      };
    case 'settings_gradle':
      return {
        filename: 'settings.gradle',
        content: buildSettingsGradle(),
        mimeType: 'text/plain;charset=utf-8',
      };
    case 'user_config_json':
      return {
        filename: 'verify-user-config.json',
        content: buildUserConfigJson(cfg, { includeSecret }),
        mimeType: 'application/json;charset=utf-8',
      };
    case 'github_workflow':
      return {
        filename: 'build-jar.yml',
        content: buildGitHubActionsWorkflow(),
        mimeType: 'text/yaml;charset=utf-8',
      };
    case 'readme_md':
      return {
        filename: 'README.md',
        content: buildSetupReadme(cfg),
        mimeType: 'text/markdown;charset=utf-8',
      };
  }
}

// ========================= PURE ZERO-DEP ZIP ARCHIVE BUILDER =========================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let j = 0; j < 8; j += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date = new Date()): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

/**
 * Builds a standards-compliant ZIP archive (STORE method, UTF-8 filenames)
 * with zero runtime dependencies so it works identically in browser & Node.js.
 */
export function buildZipArchive(files: BundleFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = getDosDateTime();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let localOffset = 0;

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanPath);
    const dataBytes = encoder.encode(file.content);
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed to extract (2.0)
    lv.setUint16(6, 0x0800, true); // General purpose bit flag (UTF-8)
    lv.setUint16(8, 0, true); // Compression method (0 = STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true); // Compressed size
    lv.setUint32(22, size, true); // Uncompressed size
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // Extra field length
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, dataBytes);

    // Central Directory File Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed to extract
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE method
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // Extra length
    cv.setUint16(32, 0, true); // File comment length
    cv.setUint16(34, 0, true); // Disk number start
    cv.setUint16(36, 0, true); // Internal attributes
    cv.setUint32(38, 0, true); // External attributes
    cv.setUint32(42, localOffset, true); // Relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralChunks.push(centralHeader);
    localOffset += localHeader.length + size;
  }

  const centralData = concatUint8Arrays(centralChunks);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // End of central directory signature
  ev.setUint16(4, 0, true); // Disk number
  ev.setUint16(6, 0, true); // Disk with central dir
  ev.setUint16(8, files.length, true); // Entries on this disk
  ev.setUint16(10, files.length, true); // Total entries
  ev.setUint32(12, centralData.length, true); // Size of central dir
  ev.setUint32(16, localOffset, true); // Offset of central dir
  ev.setUint16(20, 0, true); // Comment length

  return concatUint8Arrays([...localChunks, centralData, eocd]);
}

export function buildPluginBundleZipBytes(
  cfg: PluginBundleConfig,
  options?: { includeSecret?: boolean }
): Uint8Array {
  return buildZipArchive(buildPluginBundleFiles(cfg, options));
}
