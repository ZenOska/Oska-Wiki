# Uploaded Research Papers Storage

This directory stores uploaded project research papers (`.pdf`, `.md`, `.txt`) organized per project:

```
papers/
├── README.md
└── <project-id>/
    ├── <paper-id>.pdf   (uploaded PDF binary — opened via "View as PDF")
    ├── <paper-id>.md    (uploaded Markdown/text paper — formatted in the Research Paper view)
    └── metadata.json    (per-project paper index: title, filename, kind, size, uploadedAt, uploadedBy)
```

API endpoints (served by `server/index.mjs`):
- `GET    /api/projects/:id/papers` — list uploaded papers for a project
- `POST   /api/projects/:id/papers` — upload a `.pdf`, `.md`, or `.txt` research paper
- `GET    /api/projects/:id/papers/:paperId/file` — stream uploaded PDF inline (`application/pdf`) or raw `.md`/`.txt`
- `DELETE /api/projects/:id/papers/:paperId` — delete an uploaded paper
