// Lists the four sounds for all hosts or one; pressing one opens the system file dialog (shown by
// the worker) to pick it, and the button beside it puts it back.
import { atom, IconButton, List, ListItem, plugin, read, Row, Select, set, settings, Stack, Text, type PanelContext } from 'orca'

const SOUNDS = [
  ['choice', 'Multiple-choice question'],
  ['permission', 'Permission or input needed'],
  ['done', 'Finished'],
  ['failed', 'Finished with an error']
] as const

// Why '*': Select treats an empty value as nothing chosen, and no host id is '*'.
const ALL = '*'
const values = atom<Record<string, unknown>>({})
const hosts = atom<string[]>([])
const host = atom(ALL)

const load = async () => {
  set(values, await settings.get())
  set(hosts, (await plugin.request('hosts').catch(() => [])) as string[])
}

export function setup(ctx: PanelContext): void {
  void load()
  // Also hears the worker's write after a pick and edits made in Settings.
  ctx.subscriptions.push(settings.onDidChange(() => void load()))
}

export default function Panel() {
  const current = read(values)
  const selected = read(host)
  let overrides: Record<string, Record<string, string>> = {}
  try {
    overrides = JSON.parse(String(current.hostOverrides || '{}')) ?? {}
  } catch {
    // Unreadable overrides show as none set.
  }
  const target = (type: string) => ({ type, host: selected === ALL ? '' : selected })
  return (
    <Stack gap="sm">
      <Select
        label="Host"
        value={selected}
        options={[{ value: ALL, label: 'All hosts' }, ...read(hosts).map((id) => ({ value: id, label: id }))]}
        onChange={(value) => set(host, value)}
      />
      <Text muted>Press a sound to pick a file for it.</Text>
      {SOUNDS.map(([type, title]) => {
        const value = selected === ALL ? current[type] : overrides[selected]?.[type]
        return (
          <Row gap="xs" align="center" justify="between">
            <List label={title}>
              <ListItem
                title={title}
                description={String(value || (selected === ALL ? 'Default' : 'Same as all hosts'))}
                icon="bell"
                // 120 s is the longest Orca waits; a slower pick still lands through onDidChange.
                onPress={() => plugin.request('pick', target(type), { timeoutMs: 120000 }).catch(() => undefined)}
              />
            </List>
            <IconButton
              icon="refresh"
              label={`Reset ${title}`}
              tooltip={selected === ALL ? 'Reset to default' : 'Use the all-hosts sound'}
              variant="ghost"
              disabled={!value}
              onPress={() => plugin.request('reset', target(type)).catch(() => undefined)}
            />
          </Row>
        )
      })}
    </Stack>
  )
}
