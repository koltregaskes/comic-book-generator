import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type RefCallback } from 'react'
import {
  addPanelToPage,
  buildPublishingPackageManifest,
  buildQueueHandoffPackage,
  createAsset,
  createCharacter,
  createOutput,
  createPage,
  duplicatePage,
  insertDuplicatePage,
  createPanel,
  createPromptPack,
  exportPublishingPackageManifest,
  exportProjectPackage,
  exportQueueHandoffPackage,
  formatPanelCount,
  hasUniquePageNumbers,
  parseProjectPackage,
  promoteAssetForPublishing,
  removePanelFromPage,
  slugify,
  type CharacterProfile,
  type ComicAsset,
  type ComicBookProjectPackage,
  type ComicGenerationStatus,
  type ComicOutput,
  type ComicPage,
  type ComicPanel,
  type ComicPromptPack,
} from './project-package'
import { sampleComicBookProject } from './sample-project'

const STORAGE_KEY = 'comic-book-generator.project'

type WorkspaceSection =
  | 'overview'
  | 'characters'
  | 'pages'
  | 'prompts'
  | 'queue'
  | 'outputs'

const sectionLabels: { id: WorkspaceSection; label: string; caption: string }[] = [
  { id: 'overview', label: 'Overview', caption: 'Story and issue direction' },
  { id: 'characters', label: 'Characters', caption: 'Continuity and cast bible' },
  { id: 'pages', label: 'Pages', caption: 'Page turns and panel beats' },
  { id: 'prompts', label: 'Prompt Studio', caption: 'AI prompt packs and guidance' },
  { id: 'queue', label: 'Generation Queue', caption: 'Background image runs and asset inbox' },
  { id: 'outputs', label: 'Outputs', caption: 'Deliverables and handoff package' },
]

const generationStatuses: ComicGenerationStatus[] = [
  'draft',
  'prompt-ready',
  'queued',
  'running',
  'approved',
]

function loadInitialProject() {
  const saved = window.localStorage.getItem(STORAGE_KEY)
  if (!saved) {
    return sampleComicBookProject
  }

  try {
    return parseProjectPackage(saved)
  } catch {
    return sampleComicBookProject
  }
}

function notesFromEditor(value: string) {
  if (value === '') {
    return []
  }

  return value.split('\n')
}

function cleanNotes(notes: string[]) {
  return notes.map((note) => note.trim()).filter(Boolean)
}

function traceabilityMessage(item: {
  traceabilityStatus: 'linked' | 'missing-prompt-pack' | 'target-mismatch'
  promptPackLabel: string
  targetAsset: string
  label: string
}) {
  if (item.traceabilityStatus === 'linked') {
    return item.promptPackLabel ? `Linked to ${item.promptPackLabel}.` : 'Linked to a prompt pack.'
  }

  if (item.traceabilityStatus === 'missing-prompt-pack') {
    return 'Blocked: choose a prompt pack so this asset stays traceable.'
  }

  const packName = item.promptPackLabel || 'The linked prompt pack'
  return `Blocked: ${packName} targets "${item.targetAsset}", not "${item.label}".`
}

function App() {
  const initialProject = useMemo(loadInitialProject, [])
  const [project, setProject] = useState<ComicBookProjectPackage>(initialProject)
  const [activeSection, setActiveSection] = useState<WorkspaceSection>('overview')
  const [selectedPageId, setSelectedPageId] = useState<string | null>(initialProject.scenes[0]?.id ?? null)
  const [selectedPromptId, setSelectedPromptId] = useState<string | null>(
    initialProject.prompts[0]?.id ?? null,
  )
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(initialProject.assets[0]?.id ?? null)
  const [importMessage, setImportMessage] = useState('Ready')
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const duplicateRequestPageId = useRef<string | null>(null)
  const duplicateFocusPageId = useRef<string | null>(null)

  const persist = (nextProject: ComicBookProjectPackage) => {
    setProject(nextProject)
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProject, null, 2))
  }

  const updateProject = (
    updater: (current: ComicBookProjectPackage) => ComicBookProjectPackage,
  ) => {
    setProject((current) => {
      const nextProject = updater(current)
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProject, null, 2))
      return nextProject
    })
  }

  useEffect(() => {
    const copyId = duplicateRequestPageId.current
    if (copyId) {
      duplicateRequestPageId.current = null
      if (project.scenes.some((page) => page.id === copyId)) {
        duplicateFocusPageId.current = copyId
        setSelectedPageId(copyId)
        return
      }
    }
    if (!selectedPageId && project.scenes[0]?.id) {
      setSelectedPageId(project.scenes[0].id)
    } else if (selectedPageId && !project.scenes.some((page) => page.id === selectedPageId)) {
      setSelectedPageId(project.scenes[0]?.id ?? null)
    }
  }, [project.scenes, selectedPageId])

  useEffect(() => {
    if (!selectedPromptId && project.prompts[0]?.id) {
      setSelectedPromptId(project.prompts[0].id)
    } else if (selectedPromptId && !project.prompts.some((prompt) => prompt.id === selectedPromptId)) {
      setSelectedPromptId(project.prompts[0]?.id ?? null)
    }
  }, [project.prompts, selectedPromptId])

  useEffect(() => {
    if (!selectedAssetId && project.assets[0]?.id) {
      setSelectedAssetId(project.assets[0].id)
    } else if (selectedAssetId && !project.assets.some((asset) => asset.id === selectedAssetId)) {
      setSelectedAssetId(project.assets[0]?.id ?? null)
    }
  }, [project.assets, selectedAssetId])

  const selectedPage = project.scenes.find((page) => page.id === selectedPageId) ?? null
  const selectedPrompt = project.prompts.find((prompt) => prompt.id === selectedPromptId) ?? null
  const selectedAsset = project.assets.find((asset) => asset.id === selectedAssetId) ?? null
  const assetLabels = Array.from(
    new Set(project.assets.map((asset) => asset.label.trim()).filter(Boolean)),
  )
  const queueHandoff = useMemo(() => buildQueueHandoffPackage(project), [project])
  const publishingManifest = useMemo(() => buildPublishingPackageManifest(project), [project])
  const selectedAssetHandoff =
    selectedAsset ? queueHandoff.items.find((item) => item.id === selectedAsset.id) ?? null : null

  const metrics = useMemo(() => {
    const totalPanels = project.scenes.reduce((sum, page) => sum + page.panels.length, 0)
    const promptReady = project.prompts.filter((prompt) => prompt.status === 'prompt-ready').length
    const queuedAssets = project.assets.filter((asset) => asset.status === 'queued').length
    const approvedAssets = project.assets.filter((asset) => asset.status === 'approved').length

    return {
      pages: project.scenes.length,
      panels: totalPanels,
      characters: project.inputs.characterRoster.length,
      outputs: project.outputs.length,
      promptReady,
      queuedAssets,
      approvedAssets,
    }
  }, [project])

  const sectionCounts = {
    overview: 1,
    characters: project.inputs.characterRoster.length,
    pages: project.scenes.length,
    prompts: project.prompts.length,
    queue: project.assets.length,
    outputs: project.outputs.length,
  }

  const workflowStages = [
    {
      id: 'overview' as WorkspaceSection,
      title: 'Issue brief',
      caption: 'Set the concept, arc, and production direction.',
      count: 1,
    },
    {
      id: 'characters' as WorkspaceSection,
      title: 'Cast bible',
      caption: 'Keep roles, continuity, and visual hooks together.',
      count: sectionCounts.characters,
    },
    {
      id: 'pages' as WorkspaceSection,
      title: 'Page workbench',
      caption: 'Design turns and panel beats one page at a time.',
      count: sectionCounts.pages,
    },
    {
      id: 'prompts' as WorkspaceSection,
      title: 'Prompt studio',
      caption: 'Build prompt packs and generation intent.',
      count: sectionCounts.prompts,
    },
    {
      id: 'queue' as WorkspaceSection,
      title: 'Generation queue',
      caption: 'Track ready, queued, and approved assets.',
      count: sectionCounts.queue,
    },
    {
      id: 'outputs' as WorkspaceSection,
      title: 'Delivery dock',
      caption: 'Collect exports, runbooks, and handoff notes.',
      count: sectionCounts.outputs,
    },
  ]

  const handleImportClick = () => fileInputRef.current?.click()

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(project, null, 2))
      setImportMessage('Copied package JSON')
    } catch (error) {
      setImportMessage(
        error instanceof Error ? error.message : 'Copy failed. Check browser clipboard permissions.',
      )
    }
  }

  const handleCopyQueueHandoff = async () => {
    try {
      const handoff = buildQueueHandoffPackage(project)
      await navigator.clipboard.writeText(JSON.stringify(handoff, null, 2))
      setImportMessage('Copied queue handoff JSON')
    } catch (error) {
      setImportMessage(
        error instanceof Error ? error.message : 'Copy failed. Check browser clipboard permissions.',
      )
    }
  }

  const handleCopyPublishingManifest = async () => {
    try {
      const manifest = buildPublishingPackageManifest(project)
      await navigator.clipboard.writeText(JSON.stringify(manifest, null, 2))
      setImportMessage('Copied publishing package JSON')
    } catch (error) {
      setImportMessage(
        error instanceof Error ? error.message : 'Copy failed. Check browser clipboard permissions.',
      )
    }
  }

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    try {
      const text = await file.text()
      const nextProject = parseProjectPackage(text)
      persist(nextProject)
      setSelectedPageId(nextProject.scenes[0]?.id ?? null)
      setSelectedPromptId(nextProject.prompts[0]?.id ?? null)
      setSelectedAssetId(nextProject.assets[0]?.id ?? null)
      setImportMessage(`Imported ${file.name}`)
    } catch (error) {
      setImportMessage(
        error instanceof Error ? error.message : 'Import failed. Check the JSON package.',
      )
    } finally {
      event.target.value = ''
    }
  }

  const addCharacter = () => {
    updateProject((current) => ({
      ...current,
      inputs: {
        ...current.inputs,
        characterRoster: [
          ...current.inputs.characterRoster,
          createCharacter({ name: `Character ${current.inputs.characterRoster.length + 1}` }),
        ],
      },
      updatedAt: new Date().toISOString(),
    }))
    setActiveSection('characters')
  }

  const addPage = () => {
    const nextPage = createPage({
      summary: 'Describe the story beat, reveal, or emotional change on this page.',
      panels: [createPanel({ panelNumber: 1 })],
    })

    updateProject((current) => {
      const occupied = new Set(current.scenes.map((page) => page.pageNumber))
      let pageNumber = current.scenes.length + 1
      while (occupied.has(pageNumber)) pageNumber += 1

      return {
        ...current,
        scenes: [...current.scenes, { ...nextPage, pageNumber, title: `Page ${pageNumber}` }],
        updatedAt: new Date().toISOString(),
      }
    })
    setSelectedPageId(nextPage.id)
    setActiveSection('pages')
  }

  const duplicateSelectedPage = () => {
    if (!selectedPage || duplicateRequestPageId.current || !hasUniquePageNumbers(project.scenes)) return

    const copy = duplicatePage(selectedPage)
    duplicateRequestPageId.current = copy.id

    updateProject((current) => {
      const scenes = insertDuplicatePage(current.scenes, selectedPage.id, copy)
      if (scenes === current.scenes) return current

      return {
        ...current,
        scenes,
        updatedAt: new Date().toISOString(),
      }
    })
  }

  const addPanel = (pageId: string) => {
    updateProject((current) => ({
      ...current,
      scenes: current.scenes.map((page) => (page.id === pageId ? addPanelToPage(page) : page)),
      updatedAt: new Date().toISOString(),
    }))
  }

  const removePanel = (pageId: string, panelId: string) => {
    updateProject((current) => ({
      ...current,
      scenes: current.scenes.map((page) =>
        page.id === pageId ? removePanelFromPage(page, panelId) : page,
      ),
      updatedAt: new Date().toISOString(),
    }))
  }

  const addPromptPack = () => {
    const nextPrompt = createPromptPack({
      label: `Prompt Pack ${project.prompts.length + 1}`,
      purpose: 'Define what this pack is for before running prompts.',
    })

    updateProject((current) => ({
      ...current,
      prompts: [...current.prompts, nextPrompt],
      updatedAt: new Date().toISOString(),
    }))
    setSelectedPromptId(nextPrompt.id)
    setActiveSection('prompts')
  }

  const addAsset = () => {
    const nextAsset = createAsset({
      label: `Asset ${project.assets.length + 1}`,
      notes: 'Describe what should be generated or reviewed here.',
    })

    updateProject((current) => ({
      ...current,
      assets: [...current.assets, nextAsset],
      updatedAt: new Date().toISOString(),
    }))
    setSelectedAssetId(nextAsset.id)
    setActiveSection('queue')
  }

  const addOutput = () => {
    updateProject((current) => ({
      ...current,
      outputs: [
        ...current.outputs,
        createOutput({
          label: `Output ${current.outputs.length + 1}`,
          target: 'Describe the delivery target',
        }),
      ],
      updatedAt: new Date().toISOString(),
    }))
    setActiveSection('outputs')
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="hero-copy">
          <span className="eyebrow">Comic Story Studio</span>
          <h1>Comic Book Generator</h1>
          <p>
            Build the comic inside a real studio workspace: story direction, cast bible, page
            design, prompt engineering, generation queues, and delivery all live together now.
          </p>
          <div className="hero-actions">
            <button onClick={() => exportProjectPackage(project)}>Export Package</button>
            <button className="secondary" onClick={handleCopy}>
              Copy JSON
            </button>
            <button className="secondary" onClick={handleImportClick}>
              Import Package
            </button>
            <button
              className="ghost"
              onClick={() => {
                persist(sampleComicBookProject)
                setSelectedPageId(sampleComicBookProject.scenes[0]?.id ?? null)
                setSelectedPromptId(sampleComicBookProject.prompts[0]?.id ?? null)
                setSelectedAssetId(sampleComicBookProject.assets[0]?.id ?? null)
                setImportMessage('Sample studio loaded')
              }}
            >
              Load Sample
            </button>
          </div>
          <p className="helper-text">{importMessage}</p>
          <div className="signal-strip">
            <SignalPill label="Primary AI" value={project.inputs.primaryGenerator} />
            <SignalPill label="Runner" value={project.inputs.secondaryGenerator} />
            <SignalPill label="Goal" value={project.inputs.publishingGoal || 'Set the publishing goal'} />
          </div>
        </div>
        <div className="metric-grid">
          <MetricCard label="Pages" value={String(metrics.pages)} />
          <MetricCard label="Panels" value={formatPanelCount(metrics.panels)} />
          <MetricCard label="Prompt-ready" value={String(metrics.promptReady)} />
          <MetricCard label="Queued assets" value={String(metrics.queuedAssets)} />
        </div>
      </header>

      <main className="studio-layout">
        <aside className="studio-rail panel">
          <div className="rail-header">
            <span className="panel-kicker">Workspace</span>
            <h2>Issue flow</h2>
          </div>
          <div className="section-list">
            {sectionLabels.map((section) => (
              <button
                key={section.id}
                className={`section-button ${activeSection === section.id ? 'is-active' : ''}`}
                onClick={() => setActiveSection(section.id)}
              >
                <div>
                  <strong>{section.label}</strong>
                  <span>{section.caption}</span>
                </div>
                <em>{sectionCounts[section.id]}</em>
              </button>
            ))}
          </div>

          <div className="rail-subsection">
            <div className="subsection-heading">
              <span>Quick add</span>
            </div>
            <div className="stack-actions">
              <button className="secondary" onClick={addCharacter}>
                Add Character
              </button>
              <button className="secondary" onClick={addPage}>
                Add Page
              </button>
              <button className="secondary" onClick={addPromptPack}>
                Add Prompt Pack
              </button>
              <button className="secondary" onClick={addAsset}>
                Add Asset
              </button>
            </div>
          </div>

          <div className="rail-subsection">
            <div className="subsection-heading">
              <span>Page navigator</span>
            </div>
            <div className="mini-list">
              {project.scenes.map((page) => (
                <button
                  key={page.id}
                  className={`mini-card ${selectedPageId === page.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    setSelectedPageId(page.id)
                    setActiveSection('pages')
                  }}
                >
                  <strong>{page.title}</strong>
                  <span>
                    Page {page.pageNumber} · {page.panels.length} panels
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>

        <section className="studio-main panel">
          {activeSection === 'overview' ? (
            <div className="workspace-section workspace-section--overview">
              <SectionHeader
                kicker="Issue setup"
                title="Concept and production direction"
                description="Shape the issue at the same level you’ll use later for prompt generation and art runs."
              />
              <div className="workflow-map" aria-label="Studio workflow map">
                {workflowStages.map((stage, index) => (
                  <button
                    key={stage.id}
                    className={`workflow-card ${activeSection === stage.id ? 'is-active' : ''}`}
                    onClick={() => setActiveSection(stage.id)}
                    type="button"
                  >
                    <span className="workflow-card__step">0{index + 1}</span>
                    <strong>{stage.title}</strong>
                    <p>{stage.caption}</p>
                    <em>{stage.count}</em>
                  </button>
                ))}
              </div>
              <div className="overview-grid">
                <article className="studio-card overview-card overview-card--wide">
                  <div className="card-toolbar">
                    <div>
                      <strong>Issue brief</strong>
                      <p className="card-caption">
                        Set the core issue identity before the rest of the studio work expands.
                      </p>
                    </div>
                  </div>
                  <div className="field-grid">
                    <Field
                      label="Project title"
                      value={project.title}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          title: value,
                          slug: slugify(value),
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                    <Field
                      label="Issue number"
                      type="number"
                      value={String(project.inputs.issueNumber)}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, issueNumber: Number(value) || 1 },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                  </div>
                  <div className="field-grid">
                    <Field
                      label="Series title"
                      value={project.inputs.seriesTitle}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, seriesTitle: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                    <Field
                      label="Genre"
                      value={project.inputs.genre}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, genre: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                  </div>
                  <TextArea
                    label="Story summary"
                    value={project.summary}
                    onChange={(value) =>
                      updateProject((current) => ({
                        ...current,
                        summary: value,
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                  />
                  <div className="field-grid">
                    <TextArea
                      label="Logline"
                      value={project.inputs.logline}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, logline: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                    <TextArea
                      label="Creative goal"
                      value={project.inputs.creativeGoal}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, creativeGoal: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                  </div>
                </article>

                <article className="studio-card overview-card">
                  <div className="card-toolbar">
                    <div>
                      <strong>Continuity board</strong>
                      <p className="card-caption">
                        Keep the cast bible, arc, and visual logic in one studio-facing lane.
                      </p>
                    </div>
                    <button className="secondary tiny" onClick={addCharacter}>
                      Add Character
                    </button>
                  </div>
                  <TextArea
                    label="Issue arc"
                    value={project.inputs.arcSummary}
                    onChange={(value) =>
                      updateProject((current) => ({
                        ...current,
                        inputs: { ...current.inputs, arcSummary: value },
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                  />
                  <div className="field-grid">
                    <TextArea
                      label="Visual language"
                      value={project.inputs.visualLanguage}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, visualLanguage: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                    <TextArea
                      label="World notes"
                      value={project.inputs.worldNotes}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, worldNotes: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                  </div>
                  <div className="cast-preview">
                    {project.inputs.characterRoster.slice(0, 4).map((character) => (
                      <div className="cast-preview__item" key={character.id}>
                        <strong>{character.name}</strong>
                        <span>{character.role || 'Character role not set'}</span>
                      </div>
                    ))}
                    {project.inputs.characterRoster.length === 0 ? (
                      <div className="cast-preview__empty">
                        Add the first character to start the continuity board.
                      </div>
                    ) : null}
                  </div>
                </article>

                <article className="studio-card overview-card">
                  <div className="card-toolbar">
                    <div>
                      <strong>Production lane</strong>
                      <p className="card-caption">
                        Tie the comic issue to the AI runners and delivery intent you’ll use later.
                      </p>
                    </div>
                  </div>
                  <div className="field-grid">
                    <Field
                      label="Primary AI tool"
                      value={project.inputs.primaryGenerator}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, primaryGenerator: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                    <Field
                      label="Background runner"
                      value={project.inputs.secondaryGenerator}
                      onChange={(value) =>
                        updateProject((current) => ({
                          ...current,
                          inputs: { ...current.inputs, secondaryGenerator: value },
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                    />
                  </div>
                  <TextArea
                    label="Publishing goal"
                    value={project.inputs.publishingGoal}
                    onChange={(value) =>
                      updateProject((current) => ({
                        ...current,
                        inputs: { ...current.inputs, publishingGoal: value },
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                  />
                  <div className="studio-metrics">
                    <MetricCard label="Pages" value={String(metrics.pages)} compact />
                    <MetricCard label="Panels" value={formatPanelCount(metrics.panels)} compact />
                    <MetricCard label="Prompt-ready" value={String(metrics.promptReady)} compact />
                    <MetricCard label="Outputs" value={String(metrics.outputs)} compact />
                  </div>
                  <div className="inline-actions">
                    <button className="secondary" onClick={() => setActiveSection('characters')}>
                      Open cast
                    </button>
                    <button className="secondary" onClick={() => setActiveSection('pages')}>
                      Open pages
                    </button>
                    <button className="secondary" onClick={() => setActiveSection('prompts')}>
                      Open prompts
                    </button>
                  </div>
                </article>
              </div>
            </div>
          ) : null}

          {activeSection === 'characters' ? (
            <div className="workspace-section">
              <SectionHeader
                kicker="Continuity"
                title="Character and visual bible"
                description="Treat this as the continuity memory for offline prompt writing and generation passes."
                actionLabel="Add Character"
                onAction={addCharacter}
              />
              <div className="card-grid">
                {project.inputs.characterRoster.map((character) => (
                  <article className="studio-card" key={character.id}>
                    <div className="card-toolbar">
                      <strong>{character.name}</strong>
                      <button
                        className="ghost tiny"
                        onClick={() =>
                          updateProject((current) => ({
                            ...current,
                            inputs: {
                              ...current.inputs,
                              characterRoster: current.inputs.characterRoster.filter(
                                (item) => item.id !== character.id,
                              ),
                            },
                            updatedAt: new Date().toISOString(),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Name"
                        value={character.name}
                        onChange={(value) => updateCharacter(project, character.id, persist, { name: value })}
                      />
                      <Field
                        label="Role"
                        value={character.role}
                        onChange={(value) => updateCharacter(project, character.id, persist, { role: value })}
                      />
                    </div>
                    <TextArea
                      label="Look"
                      value={character.look}
                      onChange={(value) => updateCharacter(project, character.id, persist, { look: value })}
                    />
                    <TextArea
                      label="Continuity rules"
                      value={character.continuityRules}
                      onChange={(value) =>
                        updateCharacter(project, character.id, persist, { continuityRules: value })
                      }
                    />
                    <TextArea
                      label="Visual hooks"
                      value={character.visualHooks}
                      onChange={(value) =>
                        updateCharacter(project, character.id, persist, { visualHooks: value })
                      }
                    />
                  </article>
                ))}
              </div>
            </div>
          ) : null}

          {activeSection === 'pages' ? (
            <div className="workspace-section">
              <SectionHeader
                kicker="Storyboards"
                title="Page and panel designer"
                description="Work one page at a time so the issue feels directed instead of dumped into a single long form."
                actionLabel="Add Page"
                onAction={addPage}
              />
              <div className="pages-layout">
                <div className="page-browser">
                  {project.scenes.map((page) => (
                    <button
                      key={page.id}
                      className={`page-chip ${selectedPageId === page.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedPageId(page.id)}
                    >
                      <strong>{page.title}</strong>
                      <span>
                        Page {page.pageNumber} · {page.panels.length} panels
                      </span>
                    </button>
                  ))}
                </div>

                {selectedPage ? (
                  <PageWorkbench
                    key={selectedPage.id}
                    page={selectedPage}
                    onChange={(patch) => updatePage(project, selectedPage.id, persist, patch)}
                    onRemove={() =>
                      updateProject((current) => ({
                        ...current,
                        scenes: current.scenes.filter((item) => item.id !== selectedPage.id),
                        updatedAt: new Date().toISOString(),
                      }))
                    }
                    onAddPanel={() => addPanel(selectedPage.id)}
                    onRemovePanel={(panelId) => removePanel(selectedPage.id, panelId)}
                    onDuplicate={duplicateSelectedPage}
                    canDuplicate={hasUniquePageNumbers(project.scenes)}
                    duplicateButtonRef={(button) => {
                      if (button && duplicateFocusPageId.current === selectedPage.id) {
                        duplicateFocusPageId.current = null
                        button.focus({ preventScroll: true })
                      }
                    }}
                    onUpdatePanel={(panelId, patch) =>
                      updatePanel(project, selectedPage.id, panelId, persist, patch)
                    }
                  />
                ) : (
                  <div className="empty-state">Add a page to begin the page workbench.</div>
                )}
              </div>
            </div>
          ) : null}

          {activeSection === 'prompts' ? (
            <div className="workspace-section">
              <SectionHeader
                kicker="Prompt Studio"
                title="AI prompt packs and generation direction"
                description="This is the layer that should eventually feed your offline prompt builder and background Midjourney runner."
                actionLabel="Add Prompt Pack"
                onAction={addPromptPack}
              />
              <div className="pages-layout">
                <div className="page-browser">
                  {project.prompts.map((prompt) => (
                    <button
                      key={prompt.id}
                      className={`page-chip ${selectedPromptId === prompt.id ? 'is-selected' : ''}`}
                      onClick={() => setSelectedPromptId(prompt.id)}
                    >
                      <strong>{prompt.label}</strong>
                      <span>
                        {prompt.generator} · {prompt.status}
                      </span>
                    </button>
                  ))}
                </div>

                {selectedPrompt ? (
                  <article className="workbench-card">
                    <div className="card-toolbar">
                      <div>
                        <strong>{selectedPrompt.label}</strong>
                        <p className="card-caption">
                          Keep prompts, negative prompts, and generation intent together.
                        </p>
                      </div>
                      <button
                        className="ghost tiny"
                        onClick={() =>
                          updateProject((current) => ({
                            ...current,
                            prompts: current.prompts.filter((item) => item.id !== selectedPrompt.id),
                            updatedAt: new Date().toISOString(),
                          }))
                        }
                      >
                        Remove Pack
                      </button>
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Label"
                        value={selectedPrompt.label}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, { label: value })
                        }
                      />
                      <Field
                        label="Purpose"
                        value={selectedPrompt.purpose}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, { purpose: value })
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Generator"
                        value={selectedPrompt.generator}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, { generator: value })
                        }
                      />
                      <SelectField
                        label="Status"
                        value={selectedPrompt.status}
                        options={generationStatuses}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, {
                            status: value as ComicGenerationStatus,
                          })
                        }
                      />
                    </div>
                    <Field
                      label="Target asset"
                      value={selectedPrompt.targetAsset}
                      suggestions={assetLabels}
                      suggestionListId="asset-label-suggestions"
                      onChange={(value) =>
                        updatePrompt(project, selectedPrompt.id, persist, { targetAsset: value })
                      }
                    />
                    {selectedPrompt.targetAsset.trim() &&
                    !assetLabels.includes(selectedPrompt.targetAsset.trim()) ? (
                      <p className="card-caption">
                        No queued asset uses this target label. Match it to an asset label to clear a
                        target mismatch.
                      </p>
                    ) : null}
                    <TextArea
                      label="Cover prompt"
                      value={selectedPrompt.coverPrompt}
                      onChange={(value) =>
                        updatePrompt(project, selectedPrompt.id, persist, { coverPrompt: value })
                      }
                    />
                    <TextArea
                      label="Page prompt"
                      value={selectedPrompt.pagePrompt}
                      onChange={(value) =>
                        updatePrompt(project, selectedPrompt.id, persist, { pagePrompt: value })
                      }
                    />
                    <div className="field-grid">
                      <TextArea
                        label="Negative prompt"
                        value={selectedPrompt.negativePrompt}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, { negativePrompt: value })
                        }
                      />
                      <TextArea
                        label="Continuity notes"
                        value={selectedPrompt.continuityNotes}
                        onChange={(value) =>
                          updatePrompt(project, selectedPrompt.id, persist, {
                            continuityNotes: value,
                          })
                        }
                      />
                    </div>
                  </article>
                ) : (
                  <div className="empty-state">Add a prompt pack to begin building the AI pipeline.</div>
                )}
              </div>
            </div>
          ) : null}

          {activeSection === 'queue' ? (
            <div className="workspace-section">
              <SectionHeader
                kicker="Generation Queue"
                title="Background runs and asset inbox"
                description="Use this queue to track what should be sent to Midjourney or other image runners once prompts are approved."
                actionLabel="Add Asset"
                onAction={addAsset}
              />
              <article className="handoff-card">
                <div className="card-toolbar">
                  <div>
                    <span className="panel-kicker">Queue handoff</span>
                    <strong>Durable export for publishing and comic-video import</strong>
                    <p className="card-caption">
                      Builds a local JSON artifact with asset status, prompt-pack links, downstream targets,
                      output notes, and page/panel import data.
                    </p>
                  </div>
                  <div className="inline-actions">
                    <button className="secondary tiny" onClick={handleCopyQueueHandoff}>
                      Copy Handoff JSON
                    </button>
                    <button
                      className="ghost tiny"
                      onClick={() => {
                        exportQueueHandoffPackage(project)
                        setImportMessage('Exported queue handoff JSON')
                      }}
                    >
                      Export Handoff
                    </button>
                  </div>
                </div>
                <div className="handoff-summary">
                  <MetricCard label="Assets" value={String(queueHandoff.summary.totalAssets)} compact />
                  <MetricCard label="Linked" value={String(queueHandoff.summary.linkedAssets)} compact />
                  <MetricCard label="Approved" value={String(queueHandoff.summary.approvedAssets)} compact />
                  <MetricCard label="Blocked" value={String(queueHandoff.summary.blockedAssets)} compact />
                </div>
              </article>
              <div className="pages-layout">
                <div className="page-browser">
                  {project.assets.map((asset) => {
                    const handoffItem = queueHandoff.items.find((item) => item.id === asset.id)
                    const blocked = handoffItem?.traceabilityStatus !== 'linked'

                    return (
                      <button
                        key={asset.id}
                        className={`page-chip ${selectedAssetId === asset.id ? 'is-selected' : ''}`}
                        onClick={() => setSelectedAssetId(asset.id)}
                      >
                        <strong>{asset.label}</strong>
                        <span>
                          {asset.source} · {asset.status}
                          {blocked ? ' · blocked' : ''}
                        </span>
                      </button>
                    )
                  })}
                </div>

                {selectedAsset ? (
                  <article className="workbench-card">
                    <div className="card-toolbar">
                      <div>
                        <strong>{selectedAsset.label}</strong>
                        <p className="card-caption">
                          Track what is ready, what is queued, and what has been approved back into the issue.
                        </p>
                      </div>
                      <div className="inline-actions">
                        {selectedAsset.status !== 'approved' ? (
                          <button
                            className="secondary tiny"
                            onClick={() => {
                              updateProject((current) =>
                                promoteAssetForPublishing(current, selectedAsset.id),
                              )
                              setImportMessage(`${selectedAsset.label} promoted to approved`)
                            }}
                          >
                            Promote Approved
                          </button>
                        ) : null}
                        <button
                          className="ghost tiny"
                          onClick={() =>
                            updateProject((current) => ({
                              ...current,
                              assets: current.assets.filter((item) => item.id !== selectedAsset.id),
                              updatedAt: new Date().toISOString(),
                            }))
                          }
                        >
                          Remove Asset
                        </button>
                      </div>
                    </div>
                    {selectedAssetHandoff ? (
                      <p className="card-caption">{traceabilityMessage(selectedAssetHandoff)}</p>
                    ) : null}
                    <div className="field-grid">
                      <Field
                        label="Label"
                        value={selectedAsset.label}
                        onChange={(value) => updateAsset(project, selectedAsset.id, persist, { label: value })}
                      />
                      <Field
                        label="Type"
                        value={selectedAsset.type}
                        onChange={(value) => updateAsset(project, selectedAsset.id, persist, { type: value })}
                      />
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Source"
                        value={selectedAsset.source}
                        onChange={(value) => updateAsset(project, selectedAsset.id, persist, { source: value })}
                      />
                      <SelectField
                        label="Status"
                        value={selectedAsset.status}
                        options={generationStatuses}
                        onChange={(value) =>
                          updateAsset(project, selectedAsset.id, persist, {
                            status: value as ComicGenerationStatus,
                          })
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <label className="field">
                        <span>Prompt pack link</span>
                        <select
                          value={selectedAsset.promptPackId}
                          onChange={(event) =>
                            updateAsset(project, selectedAsset.id, persist, {
                              promptPackId: event.target.value,
                            })
                          }
                        >
                          <option value="">Unlinked</option>
                          {project.prompts.map((prompt) => (
                            <option key={prompt.id} value={prompt.id}>
                              {prompt.label} · {prompt.status}
                            </option>
                          ))}
                          {selectedAsset.promptPackId &&
                          !project.prompts.some((prompt) => prompt.id === selectedAsset.promptPackId) ? (
                            <option value={selectedAsset.promptPackId}>Missing prompt pack</option>
                          ) : null}
                        </select>
                      </label>
                      <Field
                        label="Delivery lane"
                        value={selectedAsset.deliveryLane}
                        onChange={(value) =>
                          updateAsset(project, selectedAsset.id, persist, { deliveryLane: value })
                        }
                      />
                    </div>
                    <TextArea
                      label="Queue notes"
                      value={selectedAsset.notes}
                      onChange={(value) => updateAsset(project, selectedAsset.id, persist, { notes: value })}
                    />
                  </article>
                ) : (
                  <div className="empty-state">Add a queued asset to build the generation inbox.</div>
                )}
              </div>
            </div>
          ) : null}

          {activeSection === 'outputs' ? (
            <div className="workspace-section">
              <SectionHeader
                kicker="Deliverables"
                title="Output package and handoff"
                description="Keep the final exports, notes, and AI runbook together so the issue is easy to move into the wider creative system."
                actionLabel="Add Output"
                onAction={addOutput}
              />
              <article className="handoff-card">
                <div className="card-toolbar">
                  <div>
                    <span className="panel-kicker">Publishing package</span>
                    <strong>{publishingManifest.readiness.goNoGo} for final publishing export</strong>
                    <p className="card-caption">
                      The publishing manifest combines the queue handoff with a local review checklist,
                      export artifact list, approval state, and downstream comic-video import payload.
                    </p>
                  </div>
                  <div className="inline-actions">
                    <button className="secondary tiny" onClick={handleCopyPublishingManifest}>
                      Copy Publishing JSON
                    </button>
                    <button
                      className="ghost tiny"
                      onClick={() => {
                        exportPublishingPackageManifest(project)
                        setImportMessage('Exported publishing package JSON')
                      }}
                    >
                      Export Publishing Package
                    </button>
                  </div>
                </div>
                <div className="handoff-summary">
                  <MetricCard
                    label="Checklist"
                    value={`${publishingManifest.readiness.checklistPassed}/${publishingManifest.readiness.checklistTotal}`}
                    compact
                  />
                  <MetricCard
                    label="Readiness"
                    value={`${publishingManifest.readiness.percentComplete}%`}
                    compact
                  />
                  <MetricCard
                    label="Approved"
                    value={`${publishingManifest.readiness.approvedAssets}/${publishingManifest.readiness.totalAssets}`}
                    compact
                  />
                  <MetricCard label="Blocked" value={String(publishingManifest.readiness.blockedAssets)} compact />
                </div>
                <div className="checklist-grid">
                  {publishingManifest.reviewChecklist.map((item) => (
                    <div className={`checklist-item checklist-item--${item.status}`} key={item.id}>
                      <span>{item.category}</span>
                      <strong>{item.label}</strong>
                      <p>{item.summary}</p>
                    </div>
                  ))}
                </div>
              </article>
              <div className="card-grid">
                {project.outputs.map((output) => (
                  <article className="studio-card" key={output.id}>
                    <div className="card-toolbar">
                      <strong>{output.label}</strong>
                      <button
                        className="ghost tiny"
                        onClick={() =>
                          updateProject((current) => ({
                            ...current,
                            outputs: current.outputs.filter((item) => item.id !== output.id),
                            updatedAt: new Date().toISOString(),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Label"
                        value={output.label}
                        onChange={(value) =>
                          updateOutput(project, output.id, persist, { label: value })
                        }
                      />
                      <Field
                        label="Status"
                        value={output.status}
                        onChange={(value) =>
                          updateOutput(project, output.id, persist, { status: value })
                        }
                      />
                    </div>
                    <div className="field-grid">
                      <Field
                        label="Target"
                        value={output.target}
                        onChange={(value) =>
                          updateOutput(project, output.id, persist, { target: value })
                        }
                      />
                      <Field
                        label="Format"
                        value={output.format}
                        onChange={(value) =>
                          updateOutput(project, output.id, persist, { format: value })
                        }
                      />
                    </div>
                    <TextArea
                      label="Notes"
                      value={output.notes}
                      onChange={(value) =>
                        updateOutput(project, output.id, persist, { notes: value })
                      }
                    />
                  </article>
                ))}
              </div>
              <div className="field-grid">
                <TextArea
                  label="AI runbook"
                  value={project.metrics.aiRunbook}
                  onChange={(value) =>
                    updateProject((current) => ({
                      ...current,
                      metrics: { ...current.metrics, aiRunbook: value },
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                />
                <TextArea
                  label="Working notes"
                  value={project.notes.join('\n')}
                  onChange={(value) =>
                    updateProject((current) => ({
                      ...current,
                      notes: notesFromEditor(value),
                      updatedAt: new Date().toISOString(),
                    }))
                  }
                  onBlur={() =>
                    updateProject((current) => {
                      const notes = cleanNotes(current.notes)
                      const unchanged =
                        notes.length === current.notes.length &&
                        notes.every((note, index) => note === current.notes[index])

                      if (unchanged) {
                        return current
                      }

                      return {
                        ...current,
                        notes,
                        updatedAt: new Date().toISOString(),
                      }
                    })
                  }
                />
              </div>
            </div>
          ) : null}
        </section>

        <aside className="studio-sidebar panel">
          <SectionHeader
            kicker="Studio health"
            title="AI and issue readiness"
            description="This sidebar is the bridge to the wider Creative Hub shape."
          />
          <div className="insight-grid">
            <MetricCard label="Characters" value={String(metrics.characters)} compact />
            <MetricCard label="Approved assets" value={String(metrics.approvedAssets)} compact />
            <MetricCard label="Outputs" value={String(metrics.outputs)} compact />
            <MetricCard label="Cover variants" value={String(project.metrics.coverVariants)} compact />
          </div>
          <div className="sidebar-card">
            <span className="panel-kicker">Review focus</span>
            <ul className="signal-list">
              {project.metrics.reviewFocus.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="sidebar-card">
            <span className="panel-kicker">Current selection</span>
            {activeSection === 'pages' && selectedPage ? (
              <div className="selection-card">
                <strong>{selectedPage.title}</strong>
                <span>
                  Page {selectedPage.pageNumber} · {selectedPage.panels.length} panels
                </span>
                <p>{selectedPage.summary || 'Add a page summary here.'}</p>
              </div>
            ) : null}
            {activeSection === 'prompts' && selectedPrompt ? (
              <div className="selection-card">
                <strong>{selectedPrompt.label}</strong>
                <span>
                  {selectedPrompt.generator} · {selectedPrompt.status}
                </span>
                <p>{selectedPrompt.purpose || 'Describe what this pack is meant to achieve.'}</p>
              </div>
            ) : null}
            {activeSection === 'queue' && selectedAsset ? (
              <div className="selection-card">
                <strong>{selectedAsset.label}</strong>
                <span>
                  {selectedAsset.source} · {selectedAsset.status}
                </span>
                <p>{selectedAsset.notes || 'Track generation and review notes here.'}</p>
              </div>
            ) : null}
            {!(
              (activeSection === 'pages' && selectedPage) ||
              (activeSection === 'prompts' && selectedPrompt) ||
              (activeSection === 'queue' && selectedAsset)
            ) ? (
              <div className="selection-card">
                <strong>{project.title}</strong>
                <span>{project.inputs.seriesTitle || 'Series title not set'}</span>
                <p>{project.summary || 'Use the overview to set the issue direction.'}</p>
              </div>
            ) : null}
          </div>
          <div className="sidebar-card">
            <span className="panel-kicker">Creative Hub alignment</span>
            <p className="sidebar-copy">
              Keep this tool as the focused comic workbench. The Creative Hub should remain the wider
              operating layer that links prompts, runs, reviews, and publishing together.
            </p>
          </div>
        </aside>
      </main>

      <input
        ref={fileInputRef}
        className="hidden-file-input"
        type="file"
        accept="application/json,.json"
        onChange={handleImport}
      />
    </div>
  )
}

type SectionHeaderProps = {
  kicker: string
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}

type PageWorkbenchMode = 'brief' | 'panels' | 'lettering'

function SectionHeader({ kicker, title, description, actionLabel, onAction }: SectionHeaderProps) {
  return (
    <div className="section-header">
      <div>
        <span className="panel-kicker">{kicker}</span>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      {actionLabel && onAction ? (
        <button className="secondary" onClick={onAction}>
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

type PageWorkbenchProps = {
  page: ComicPage
  onChange: (patch: Partial<ComicPage>) => void
  onRemove: () => void
  onAddPanel: () => void
  onRemovePanel: (panelId: string) => void
  onDuplicate: () => void
  canDuplicate: boolean
  duplicateButtonRef: RefCallback<HTMLButtonElement>
  onUpdatePanel: (panelId: string, patch: Partial<ComicPanel>) => void
}

function PageWorkbench({
  page,
  onChange,
  onRemove,
  onAddPanel,
  onRemovePanel,
  onDuplicate,
  canDuplicate,
  duplicateButtonRef,
  onUpdatePanel,
}: PageWorkbenchProps) {
  const [activeMode, setActiveMode] = useState<PageWorkbenchMode>('brief')
  const duplicateHelpId = useId()

  const workbenchModes: { id: PageWorkbenchMode; label: string; caption: string }[] = [
    { id: 'brief', label: 'Page Brief', caption: 'Story turn, layout, and direction' },
    { id: 'panels', label: 'Panel Beats', caption: 'Action and prompt drafting' },
    { id: 'lettering', label: 'Dialogue Pass', caption: 'Captions, balloons, and copy' },
  ]

  return (
    <article className="workbench-card">
      <div className="card-toolbar workbench-toolbar">
        <div>
          <strong>{page.title}</strong>
          <p className="card-caption">
            Page {page.pageNumber} · {page.panels.length} {page.panels.length === 1 ? 'panel' : 'panels'}
          </p>
        </div>
        <div className="inline-actions">
          <button className="secondary tiny" onClick={onAddPanel}>
            Add Panel
          </button>
          <button
            className="secondary tiny"
            onClick={onDuplicate}
            ref={duplicateButtonRef}
            aria-disabled={!canDuplicate}
            aria-describedby={canDuplicate ? undefined : duplicateHelpId}
          >
            Duplicate Page
          </button>
          <button className="ghost tiny" onClick={onRemove}>
            Remove Page
          </button>
        </div>
        {!canDuplicate ? (
          <p className="card-caption" id={duplicateHelpId}>Give each page a different positive whole number before duplicating.</p>
        ) : null}
      </div>

      <div className="workbench-summary-strip">
        <div className="metric-card compact">
          <span>Location</span>
          <strong>{page.location || 'Set scene'}</strong>
        </div>
        <div className="metric-card compact">
          <span>Turn moment</span>
          <strong>{page.turnMoment ? 'Set' : 'Pending'}</strong>
        </div>
        <div className="metric-card compact">
          <span>Panel beats</span>
          <strong>{page.panels.length}</strong>
        </div>
      </div>

      <div className="workbench-mode-strip" role="tablist" aria-label="Page workbench modes">
        {workbenchModes.map((mode) => (
          <button
            key={mode.id}
            className={`workbench-mode ${activeMode === mode.id ? 'is-active' : ''}`}
            onClick={() => setActiveMode(mode.id)}
            type="button"
          >
            <strong>{mode.label}</strong>
            <span>{mode.caption}</span>
          </button>
        ))}
      </div>

      {activeMode === 'brief' ? (
        <div className="workbench-mode-panel">
          <div className="field-grid">
            <Field label="Page title" value={page.title} onChange={(value) => onChange({ title: value })} />
            <Field
              label="Page number"
              type="number"
              value={String(page.pageNumber)}
              onChange={(value) => onChange({ pageNumber: Number(value) || 1 })}
            />
          </div>
          <div className="field-grid">
            <Field label="Location" value={page.location} onChange={(value) => onChange({ location: value })} />
            <Field
              label="Panel count"
              type="number"
              value={String(page.panels.length)}
              onChange={() => undefined}
              disabled
            />
          </div>
          <TextArea label="Page summary" value={page.summary} onChange={(value) => onChange({ summary: value })} />
          <TextArea
            label="Turn moment"
            value={page.turnMoment}
            onChange={(value) => onChange({ turnMoment: value })}
          />
        </div>
      ) : null}

      {activeMode === 'panels' ? (
        <div className="workbench-mode-panel">
          <div className="subsection-heading">
            <span>Panels</span>
            <strong>{page.panels.length} total</strong>
          </div>
          <div className="panel-grid">
            {page.panels.map((panel) => (
              <div className="panel-card" key={panel.id}>
                <div className="card-toolbar">
                  <strong>Panel {panel.panelNumber}</strong>
                  <button className="ghost tiny" onClick={() => onRemovePanel(panel.id)} type="button">
                    Remove Panel
                  </button>
                </div>
                <div className="field-grid">
                  <Field
                    label="Panel #"
                    type="number"
                    value={String(panel.panelNumber)}
                    onChange={(value) =>
                      onUpdatePanel(panel.id, { panelNumber: Number(value) || panel.panelNumber })
                    }
                  />
                  <Field
                    label="Framing"
                    value={panel.framing}
                    onChange={(value) => onUpdatePanel(panel.id, { framing: value })}
                  />
                </div>
                <TextArea
                  label="Action"
                  value={panel.action}
                  onChange={(value) => onUpdatePanel(panel.id, { action: value })}
                />
                <TextArea
                  label="Panel prompt"
                  value={panel.prompt}
                  onChange={(value) => onUpdatePanel(panel.id, { prompt: value })}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {activeMode === 'lettering' ? (
        <div className="workbench-mode-panel">
          <div className="field-grid">
            <TextArea
              label="Dialogue notes"
              value={page.dialogueNotes}
              onChange={(value) => onChange({ dialogueNotes: value })}
            />
            <TextArea
              label="Lettering notes"
              value={page.letteringNotes}
              onChange={(value) => onChange({ letteringNotes: value })}
            />
          </div>
          <div className="panel-grid panel-grid--lettering">
            {page.panels.map((panel) => (
              <div className="panel-card" key={panel.id}>
                <div className="subsection-heading">
                  <span>
                    Panel {panel.panelNumber}
                    {panel.framing ? ` · ${panel.framing}` : ''}
                  </span>
                  <button className="ghost tiny" onClick={() => onRemovePanel(panel.id)} type="button">
                    Remove Panel
                  </button>
                </div>
                <TextArea
                  label="Dialogue"
                  value={panel.dialogue}
                  onChange={(value) => onUpdatePanel(panel.id, { dialogue: value })}
                />
                <TextArea
                  label="Caption"
                  value={panel.caption}
                  onChange={(value) => onUpdatePanel(panel.id, { caption: value })}
                />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  )
}

function updateCharacter(
  project: ComicBookProjectPackage,
  characterId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<CharacterProfile>,
) {
  persist({
    ...project,
    inputs: {
      ...project.inputs,
      characterRoster: project.inputs.characterRoster.map((character) =>
        character.id === characterId ? { ...character, ...patch } : character,
      ),
    },
    updatedAt: new Date().toISOString(),
  })
}

function updatePage(
  project: ComicBookProjectPackage,
  pageId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<ComicPage>,
) {
  persist({
    ...project,
    scenes: project.scenes.map((page) => {
      if (page.id !== pageId) {
        return page
      }
      const nextPage = { ...page, ...patch }
      return { ...nextPage, panelCount: nextPage.panels.length }
    }),
    updatedAt: new Date().toISOString(),
  })
}

function updatePanel(
  project: ComicBookProjectPackage,
  pageId: string,
  panelId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<ComicPanel>,
) {
  persist({
    ...project,
    scenes: project.scenes.map((page) =>
      page.id === pageId
        ? {
            ...page,
            panels: page.panels.map((panel) => (panel.id === panelId ? { ...panel, ...patch } : panel)),
            panelCount: page.panels.length,
          }
        : page,
    ),
    updatedAt: new Date().toISOString(),
  })
}

function updatePrompt(
  project: ComicBookProjectPackage,
  promptId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<ComicPromptPack>,
) {
  persist({
    ...project,
    prompts: project.prompts.map((prompt) => (prompt.id === promptId ? { ...prompt, ...patch } : prompt)),
    updatedAt: new Date().toISOString(),
  })
}

function updateAsset(
  project: ComicBookProjectPackage,
  assetId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<ComicAsset>,
) {
  persist({
    ...project,
    assets: project.assets.map((asset) => (asset.id === assetId ? { ...asset, ...patch } : asset)),
    updatedAt: new Date().toISOString(),
  })
}

function updateOutput(
  project: ComicBookProjectPackage,
  outputId: string,
  persist: (project: ComicBookProjectPackage) => void,
  patch: Partial<ComicOutput>,
) {
  persist({
    ...project,
    outputs: project.outputs.map((output) => (output.id === outputId ? { ...output, ...patch } : output)),
    updatedAt: new Date().toISOString(),
  })
}

type MetricCardProps = {
  label: string
  value: string
  compact?: boolean
}

function MetricCard({ label, value, compact = false }: MetricCardProps) {
  return (
    <div className={`metric-card ${compact ? 'compact' : ''}`}>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function SignalPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="signal-pill">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

type FieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'number'
  disabled?: boolean
  suggestions?: readonly string[]
  suggestionListId?: string
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  disabled = false,
  suggestions,
  suggestionListId,
}: FieldProps) {
  const suggestionList = suggestions ?? []
  const listId = suggestionList.length > 0 ? suggestionListId ?? 'field-suggestions' : undefined

  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value}
        disabled={disabled}
        list={listId}
        onChange={(event) => onChange(event.target.value)}
      />
      {listId ? (
        <datalist id={listId}>
          {suggestionList.map((suggestion) => (
            <option key={suggestion} value={suggestion} />
          ))}
        </datalist>
      ) : null}
    </label>
  )
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: readonly string[]
  onChange: (value: string) => void
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  )
}

type TextAreaProps = {
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
}

function TextArea({ label, value, onChange, onBlur }: TextAreaProps) {
  return (
    <label className="field field-textarea">
      <span>{label}</span>
      <textarea
        rows={5}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
    </label>
  )
}

export default App
