export type WorkspaceTabKind = 'notepad' | 'terminal' | 'research' | 'history' | 'demo';

export type NoteLinkType =
  | 'research-note'
  | 'setup-instructions'
  | 'debugging-record'
  | 'demonstration-result'
  | 'handoff-note'
  | 'decision-evidence'
  | 'task';

export interface NoteRevision {
  savedAt: string;
  author: string;
  content: string;
}

export interface WorkspaceTab {
  id: string;
  kind: WorkspaceTabKind;
  title: string;
  projectId: string; // 'global' or a project id
  linkType: NoteLinkType;
  content: string;
  savedContent: string;
  dirty: boolean;
  author: string;
  updatedAt: string;
  revisions: NoteRevision[];
  noteMode: 'write' | 'split' | 'preview';
  pane: 'primary' | 'secondary';
}

export interface WorkspaceState {
  version: number;
  profileId: string;
  restoreOnLoad: boolean;
  open: boolean;
  splitPane: boolean;
  splitRatio: number; // percentage width for primary pane (25..75)
  dockHeight: number; // px (240..640)
  activeTabId: string | null;
  activeSecondaryTabId: string | null;
  tabs: WorkspaceTab[];
  commandLog: Array<{ ts: string; projectId: string; cmd: string; summary: string }>;
}

export interface HubProjectRef {
  id: string;
  name: string;
  category: string;
  stage: string;
  visibility: string;
  repoFullName: string;
  lastVerified: string;
  pushed: string;
  summary: string;
}

export const WORKSPACE_PROFILES = ['inkesk', 'harsh', 'kushagra', 'anveshna', 'vanshika'] as const;

export const NOTE_LINK_LABELS: Record<NoteLinkType, string> = {
  'research-note': 'Research note',
  'setup-instructions': 'Setup instructions',
  'debugging-record': 'Debugging record',
  'demonstration-result': 'Demonstration result',
  'handoff-note': 'Handoff note',
  'decision-evidence': 'Decision evidence',
  task: 'Task',
};

export const TAB_ICONS: Record<WorkspaceTabKind, string> = {
  notepad: '📝',
  terminal: '>_',
  research: '🔬',
  history: '🕒',
  demo: '▶',
};
