/**
 * Lazy-loaded Notion-Style Block Editor powered by @milkdown/crepe (100% MIT).
 * Code-split via dynamic import() so /feed and read-only project views load 0 KB of editor code.
 * Supports /slash commands, drag block handles, floating toolbar, GFM tables, checklists,
 * CodeMirror blocks, and clean Markdown-in / Markdown-out Git persistence.
 */

export interface MountedNotionEditor {
  getMarkdown(): string;
  setTheme(theme: 'dark' | 'light'): void;
  setReadonly(readonly: boolean): void;
  destroy(): Promise<void>;
}

let stylesLoaded = false;

export async function mountNotionEditor(opts: {
  root: HTMLElement;
  initialMarkdown: string;
  theme: 'dark' | 'light';
  readonly?: boolean;
  onChange?: (markdown: string) => void;
}): Promise<MountedNotionEditor> {
  const [{ Crepe }] = await Promise.all([
    import('@milkdown/crepe'),
    stylesLoaded
      ? Promise.resolve()
      : Promise.all([
          import('@milkdown/crepe/theme/common/style.css'),
          import('@milkdown/crepe/theme/frame.css'),
          import('@milkdown/crepe/theme/frame-dark.css'),
        ]).then(() => {
          stylesLoaded = true;
        }),
  ]);

  const crepe = new Crepe({
    root: opts.root,
    defaultValue: opts.initialMarkdown,
    theme: opts.theme === 'dark' ? 'frame-dark' : 'frame',
    features: {
      [Crepe.Feature.AI]: false,
      [Crepe.Feature.BlockEdit]: true,
      [Crepe.Feature.Toolbar]: true,
      [Crepe.Feature.Table]: true,
      [Crepe.Feature.ListItem]: true,
      [Crepe.Feature.CodeMirror]: true,
      [Crepe.Feature.Placeholder]: true,
      [Crepe.Feature.LinkTooltip]: true,
      [Crepe.Feature.Cursor]: true,
      [Crepe.Feature.ImageBlock]: true,
      [Crepe.Feature.Latex]: false,
    },
    featureConfigs: {
      [Crepe.Feature.Placeholder]: {
        text: 'Type / for headings, checklists, tables, or code blocks…',
        mode: 'doc',
      },
    },
  });

  if (opts.onChange) {
    crepe.on((listener) => {
      listener.markdownUpdated((_, md, prev) => {
        if (md !== prev) opts.onChange?.(md);
      });
    });
  }

  await crepe.create();
  if (opts.readonly) {
    try { crepe.setReadonly(true); } catch {}
  }

  return {
    getMarkdown() {
      try {
        return crepe.getMarkdown();
      } catch {
        return opts.initialMarkdown;
      }
    },
    setTheme(nextTheme: 'dark' | 'light') {
      try {
        crepe.setTheme(nextTheme === 'dark' ? 'frame-dark' : 'frame');
      } catch {}
    },
    setReadonly(ro: boolean) {
      try {
        crepe.setReadonly(ro);
      } catch {}
    },
    async destroy() {
      try {
        await crepe.destroy();
      } catch {}
    },
  };
}
