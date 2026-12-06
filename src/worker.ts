// Plays a sound when an agent needs you or finishes, chosen by notification type and host.
// Orca transpiles this file when it loads: no build step.
import { execFile, spawn } from 'node:child_process'
import type { OrcaWorkerApi, PluginEvents } from 'orca/worker'

export const TYPES = ['choice', 'permission', 'done', 'failed'] as const
export type SoundType = (typeof TYPES)[number]
type Sounds = Partial<Record<SoundType, string>>

const mac = process.platform === 'darwin'
// Names of system sounds: /System/Library/Sounds on macOS, C:\Windows\Media on Windows.
const DEFAULTS: Record<SoundType, string> = mac
  ? { choice: 'Glass', permission: 'Ping', done: 'Hero', failed: 'Basso' }
  : { choice: 'Windows Notify Calendar', permission: 'Windows Notify Messaging', done: 'tada', failed: 'Windows Critical Stop' }

/** The sound type a status change calls for, or null for none. */
export function classify(event: PluginEvents['agent.status.changed']): SoundType | null {
  // Why mainAgent: a subagent finishing is not the turn finishing.
  const { state, outcome } = event.mainAgent ?? { state: event.state, outcome: undefined }
  if (state === 'blocked' || state === 'waiting') return 'permission'
  if (state !== 'done') return null
  if (outcome === 'failure') return 'failed'
  // The person stopped it themselves, or a newer turn replaced it: nothing to announce.
  return outcome === 'cancellation' || outcome === 'interruption' || outcome === 'superseded' ? null : 'done'
}

/** Host override, else the type's own setting, else the platform default; 'none' is silence. */
export function soundFor(type: SoundType, hostId: string, base: Sounds, hostOverrides: string): string | null {
  let hosts: Record<string, Sounds> = {}
  try {
    hosts = JSON.parse(hostOverrides || '{}')
  } catch {
    // A typo in the JSON should not silence everything: fall back to the per-type sounds.
  }
  const name = hosts?.[hostId]?.[type] || base[type] || DEFAULTS[type]
  if (name === 'none') return null
  if (/[\\/]/.test(name)) return name
  return mac ? `/System/Library/Sounds/${name}.aiff` : `C:\\Windows\\Media\\${name}.wav`
}

/** The overrides JSON with one host's sound set, or removed when `file` is empty. */
export function withOverride(hostOverrides: string, hostId: string, type: SoundType, file: string): string {
  let hosts: Record<string, Sounds> = {}
  try {
    hosts = JSON.parse(hostOverrides || '{}') ?? {}
  } catch {
    // Unreadable JSON held no usable overrides: start over rather than refuse the pick.
  }
  const sounds = { ...hosts[hostId], [type]: file }
  if (!file) delete sounds[type]
  if (Object.keys(sounds).length) hosts[hostId] = sounds
  else delete hosts[hostId]
  return JSON.stringify(hosts, null, 2)
}

/** The host named inside an event's workspace id (`identity:wt2:<host>:<instance>`), or null for another form. */
export function hostOf(workspaceId: string): string | null {
  return /^identity:wt2:(.+):[^:]+$/.exec(workspaceId)?.[1] ?? null
}

export default function activate(orca: OrcaWorkerApi): void {
  // Hosts notifications came from since start, so the panel can offer ones no listed workspace is on.
  const seen = new Set<string>()
  // Last sound per terminal, so a repeated status or the prompt behind a question is not a second sound.
  const last = new Map<string, { type: SoundType; at: number }>()

  const notify = async (type: SoundType, key: string, workspaceId: string | null | undefined) => {
    const prev = last.get(key)
    const now = Date.now()
    if (prev && (prev.type === type || (prev.type === 'choice' && type === 'permission')) && now - prev.at < 5000) return
    last.set(key, { type, at: now })

    let hostId = 'local'
    // Why hostOf first: events name workspaces by identity key, which workspace.list ids do not match.
    const named = workspaceId ? hostOf(workspaceId) : 'local'
    if (named) hostId = named
    else {
      const { workspaces } = await orca.host.call('workspace.list', undefined)
      const workspace = workspaces.find((w) => w.id === workspaceId)
      hostId = workspace?.hostId ?? 'local'
      // An unlisted workspace still sounds as local, but the log shows the host could not be told.
      if (!workspace) orca.log(`workspace ${workspaceId} is not in workspace.list: treating it as local`)
    }
    seen.add(hostId)
    const base: Sounds = {}
    for (const t of TYPES) base[t] = String((await orca.settings.get(t)) ?? '')
    const file = soundFor(type, hostId, base, String((await orca.settings.get('hostOverrides')) ?? ''))
    orca.log(`${type} on ${hostId}: ${file ?? 'silent'}`)
    if (file) play(file)
  }
  const play = (file: string) => {
    const [cmd, args] = mac
      ? ['afplay', [file]]
      : ['powershell', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${file.replace(/'/g, "''")}').PlaySync()`]]
    spawn(cmd, args, { stdio: 'ignore' }).on('error', (error) => orca.log(`could not play ${file}: ${error.message}`))
  }

  // The panel's click: Orca has no open-file API, so the worker shows the system's own file dialog.
  // `host` '' means every host: the type's own setting. Otherwise that host's override.
  const target = (input: unknown) => {
    const { type, host } = (input ?? {}) as { type?: unknown; host?: unknown }
    const found = TYPES.find((t) => t === type)
    if (!found || typeof host !== 'string') throw Object.assign(new Error('expected { type, host }'), { code: 'invalid_params' })
    return { type: found, host }
  }
  const save = async (type: SoundType, host: string, file: string) =>
    host
      ? orca.settings.set('hostOverrides', withOverride(String((await orca.settings.get('hostOverrides')) ?? ''), host, type, file))
      : orca.settings.set(type, file)

  orca.panels.handle('reset', async (input) => {
    const { type, host } = target(input)
    await save(type, host, '')
    return null
  })

  // Hosts the panel offers: this machine, every host a workspace is on, any heard from, and any with overrides.
  orca.panels.handle('hosts', async () => {
    const { workspaces } = await orca.host.call('workspace.list', undefined)
    let overridden: string[] = []
    try {
      overridden = Object.keys(JSON.parse(String((await orca.settings.get('hostOverrides')) || '{}')) ?? {})
    } catch {
      // Unreadable overrides name no hosts.
    }
    return [...new Set(['local', ...workspaces.map((w) => w.hostId ?? 'local'), ...seen, ...overridden])]
  })

  orca.panels.handle('pick', async (input) => {
    const { type, host } = target(input)
    const [cmd, args] = mac
      ? ['osascript', ['-e', 'tell me to activate', '-e', 'POSIX path of (choose file with prompt "Pick a sound" of type {"public.audio"} default location POSIX file "/System/Library/Sounds")']]
      : ['powershell', ['-NoProfile', '-STA', '-Command', "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object Windows.Forms.OpenFileDialog; $d.Filter = 'WAV sounds|*.wav'; $d.InitialDirectory = 'C:\\Windows\\Media'; if ($d.ShowDialog((New-Object Windows.Forms.Form -Property @{ TopMost = $true })) -eq 'OK') { $d.FileName }"]]
    // A cancelled dialog exits non-zero (macOS) or prints nothing (Windows): both mean no change.
    const file = await new Promise<string>((resolve) => execFile(cmd, args, (_error, stdout) => resolve(String(stdout).trim())))
    if (!file) return null
    await save(type, host, file)
    play(file)
    return file
  })
  const report = (error: unknown) => orca.log(`failed: ${error instanceof Error ? error.message : String(error)}`)

  orca.events.on('agent.status.changed', (event) => {
    const type = classify(event)
    if (type) return notify(type, event.terminalId ?? event.paneKey, event.workspaceListId ?? event.workspaceId).catch(report)
  })

  // Why a hook: only the tool name tells a multiple-choice question from a permission prompt.
  orca.hooks.on('agent.tool.before', (event) => {
    // Not awaited: the agent waits on this hook, so return at once and let the call through.
    if (event.tool === 'AskUserQuestion') void notify('choice', event.terminalId ?? '', event.workspaceId).catch(report)
  })
}
