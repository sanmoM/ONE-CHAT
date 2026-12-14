import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  FlaskConical,
  History,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  useLogExecutionMutation,
  useSaveWorkflowMutation,
  useTeamsQuery,
  useWorkflowExecutionsQuery,
  useWorkflowsQuery,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import {
  AutomationExecution,
  AutomationStep,
  AutomationWorkflow,
  ChannelType,
} from '@/types';
import { Button } from '@/components/ui/button';
import { ColumnDef, DataTable } from '@/components/ui/data-table';
import { Dialog } from '@/components/ui/dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, StatusIndicator } from '@/components/ui/status-indicator';
import { Switch } from '@/components/ui/switch';
import { UnderlineTabs } from '@/components/ui/tabs';
import { ChannelIcon } from '@/components/shared/ChannelMark';
import { cn, formatRelativeTime } from '@/lib/utils';

const TRIGGER_TEMPLATES = [
  { title: 'Inbound Message Received', detail: 'Triggers when a new customer message arrives' },
  { title: 'Widget Conversation Started', detail: 'Triggers when a website visitor initiates chat' },
  { title: 'AI Sentiment Classified Negative', detail: 'Triggers when customer sentiment drops to Negative' },
  { title: 'Keyword Matched', detail: 'Triggers when message contains a specific phrase' },
];

const ACTION_TEMPLATES = [
  { title: 'Assign to Team', defaultDetail: 'Customer Operations' },
  { title: 'Set Priority', defaultDetail: 'High' },
  { title: 'Send Auto-Reply', defaultDetail: 'Thank you for contacting us! An agent is reviewing your message.' },
  { title: 'Add Label', defaultDetail: 'Priority Escalation' },
  { title: 'Escalate to Supervisor', defaultDetail: 'Notify on-duty shift supervisor' },
];

export function AutomationPage() {
  const { data: workflows = [] } = useWorkflowsQuery();
  const { data: executions = [] } = useWorkflowExecutionsQuery();
  const { data: teams = [] } = useTeamsQuery();
  const saveWorkflow = useSaveWorkflowMutation();
  const logExecution = useLogExecutionMutation();
  const pushToast = useAppStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<'editor' | 'history'>('editor');
  const [selectedId, setSelectedId] = useState('');

  // Create workflow dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [wfName, setWfName] = useState('');
  const [wfDesc, setWfDesc] = useState('');
  const [wfScope, setWfScope] = useState<ChannelType | 'all'>('all');
  const [wfTrigger, setWfTrigger] = useState(TRIGGER_TEMPLATES[0].title);

  // Add step builder state
  const [newStepKind, setNewStepKind] = useState<AutomationStep['kind']>('condition');
  const [condField, setCondField] = useState('channel');
  const [condOperator, setCondOperator] = useState('equals');
  const [condValue, setCondValue] = useState('whatsapp');
  const [actionType, setActionType] = useState(ACTION_TEMPLATES[0].title);
  const [actionParam, setActionParam] = useState(ACTION_TEMPLATES[0].defaultDetail);
  const [triggerChoice, setTriggerChoice] = useState(TRIGGER_TEMPLATES[0].title);

  // Workflow test simulator state
  const [testPanelOpen, setTestPanelOpen] = useState(false);
  const [testChannel, setTestChannel] = useState<ChannelType>('whatsapp');
  const [testContactName, setTestContactName] = useState('');
  const [testContactTag, setTestContactTag] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [testResults, setTestResults] = useState<Array<{ stepTitle: string; outcome: string; passed: boolean }> | null>(null);

  // Execution history filters
  const [historyFilter, setHistoryFilter] = useState<'all' | AutomationExecution['status']>('all');

  const selected = workflows.find((w) => w.id === selectedId) ?? workflows[0];

  const handleCreateWorkflow = async () => {
    if (!wfName.trim()) return;
    const triggerDef = TRIGGER_TEMPLATES.find((t) => t.title === wfTrigger) ?? TRIGGER_TEMPLATES[0];
    const created: AutomationWorkflow = {
      id: `wf_${Date.now()}`,
      name: wfName.trim(),
      description: wfDesc.trim() || 'Automated routing and response sequence.',
      enabled: false,
      channelScope: wfScope,
      executionsCount: 0,
      lastTriggeredAt: new Date().toISOString(),
      steps: [
        {
          id: `st_${Date.now()}`,
          kind: 'trigger',
          title: triggerDef.title,
          detail: triggerDef.detail,
        },
      ],
    };
    await saveWorkflow.mutateAsync(created);
    setSelectedId(created.id);
    setCreateOpen(false);
    setWfName('');
    setWfDesc('');
    pushToast({ title: 'Workflow created', description: created.name, variant: 'success' });
  };

  const handleAddStep = async () => {
    if (!selected) return;
    let step: AutomationStep;

    if (newStepKind === 'condition') {
      if (!condValue.trim()) return;
      step = {
        id: `st_${Date.now()}`,
        kind: 'condition',
        title: `If ${condField} ${condOperator} "${condValue.trim()}"`,
        detail: `Evaluate ${condField} ${condOperator} ${condValue.trim()}`,
        field: condField,
        operator: condOperator,
        value: condValue.trim(),
      };
    } else if (newStepKind === 'action') {
      if (!actionParam.trim()) return;
      step = {
        id: `st_${Date.now()}`,
        kind: 'action',
        title: actionType,
        detail: actionParam.trim(),
      };
    } else {
      const trig = TRIGGER_TEMPLATES.find((t) => t.title === triggerChoice) ?? TRIGGER_TEMPLATES[0];
      step = {
        id: `st_${Date.now()}`,
        kind: 'trigger',
        title: trig.title,
        detail: trig.detail,
      };
    }

    await saveWorkflow.mutateAsync({
      ...selected,
      steps: [...selected.steps, step],
    });
    pushToast({ title: 'Node added to workflow', variant: 'success' });
  };

  const handleMoveStep = async (idx: number, dir: -1 | 1) => {
    if (!selected) return;
    const target = idx + dir;
    if (target < 0 || target >= selected.steps.length) return;
    const nextSteps = [...selected.steps];
    const [moved] = nextSteps.splice(idx, 1);
    nextSteps.splice(target, 0, moved);
    await saveWorkflow.mutateAsync({ ...selected, steps: nextSteps });
  };

  const handleRemoveStep = async (stepId: string) => {
    if (!selected) return;
    await saveWorkflow.mutateAsync({
      ...selected,
      steps: selected.steps.filter((s) => s.id !== stepId),
    });
  };

  const runSimulation = async () => {
    if (!selected) return;
    let allConditionsPass = true;
    const stepLog: Array<{ stepTitle: string; outcome: string; passed: boolean }> = [];

    for (const step of selected.steps) {
      if (step.kind === 'trigger') {
        const scopeMatch = selected.channelScope === 'all' || selected.channelScope === testChannel;
        stepLog.push({
          stepTitle: step.title,
          outcome: scopeMatch ? `Triggered on ${testChannel}` : `Channel mismatch (${testChannel})`,
          passed: scopeMatch,
        });
        if (!scopeMatch) allConditionsPass = false;
      } else if (step.kind === 'condition') {
        let actual = '';
        if (step.field === 'channel') actual = testChannel;
        else if (step.field === 'contact.tag') actual = testContactTag;
        else actual = testMessage;

        const target = (step.value ?? '').toLowerCase();
        const actualLower = actual.toLowerCase();
        let matched = true;
        if (step.field && step.value) {
          if (step.operator === 'equals') matched = actualLower === target;
          else if (step.operator === 'not_equals') matched = actualLower !== target;
          else matched = actualLower.includes(target);
        } else {
          matched = false;
        }
        stepLog.push({
          stepTitle: step.title,
          outcome: matched ? 'Condition matched' : `Condition false ("${actual}")`,
          passed: matched,
        });
        if (!matched) allConditionsPass = false;
      } else {
        stepLog.push({
          stepTitle: `${step.title}: ${step.detail}`,
          outcome: allConditionsPass ? 'Action executed' : 'Skipped (prior condition failed)',
          passed: allConditionsPass,
        });
      }
    }

    setTestResults(stepLog);
    const status: AutomationExecution['status'] = allConditionsPass ? 'Executed' : 'Skipped';

    await saveWorkflow.mutateAsync({
      ...selected,
      executionsCount: selected.executionsCount + 1,
      lastTriggeredAt: new Date().toISOString(),
    });

    await logExecution.mutateAsync({
      workflowId: selected.id,
      workflowName: selected.name,
      contactName: testContactName || 'Test Contact',
      channel: testChannel,
      status,
      durationMs: Math.floor(85 + Math.random() * 80),
      summary: allConditionsPass
        ? `Simulation executed ${selected.steps.length} nodes cleanly.`
        : 'Simulation skipped action nodes due to unmet condition.',
    });

    pushToast({
      title: `Workflow test ${status.toLowerCase()}`,
      description: 'Execution recorded in Execution History.',
      variant: allConditionsPass ? 'success' : 'default',
    });
  };

  const filteredExecutions = useMemo(
    () =>
      historyFilter === 'all'
        ? executions
        : executions.filter((ex) => ex.status === historyFilter),
    [executions, historyFilter]
  );

  const historyColumns: ColumnDef<AutomationExecution>[] = [
    {
      key: 'workflow',
      header: 'Workflow',
      render: (ex) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-slate-100">{ex.workflowName}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{ex.summary}</p>
        </div>
      ),
    },
    {
      key: 'contact',
      header: 'Contact & Channel',
      render: (ex) => (
        <div className="flex items-center gap-2">
          <ChannelIcon channel={ex.channel} className="h-4 w-4 shrink-0" />
          <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
            {ex.contactName}
          </span>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (ex) => (
        <StatusIndicator
          tone={
            ex.status === 'Executed'
              ? 'success'
              : ex.status === 'Skipped'
              ? 'warning'
              : 'danger'
          }
          label={ex.status}
        />
      ),
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      render: (ex) => (
        <span className="font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
          {ex.durationMs}ms
        </span>
      ),
    },
    {
      key: 'executedAt',
      header: 'Timestamp',
      align: 'right',
      render: (ex) => (
        <span className="text-xs text-slate-500 tabular-nums">
          {formatRelativeTime(ex.executedAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="p-5 lg:p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            Automation Workflow Builder
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Design trigger, condition, and action pipelines, simulate payloads, and audit execution logs.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Create Workflow
        </Button>
      </div>

      <UnderlineTabs
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'editor', label: `Visual Workflow Editor (${workflows.length})` },
          { id: 'history', label: `Execution History (${executions.length})` },
        ]}
      />

      {activeTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Left Workflow List */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 h-fit">
            {workflows.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No automation workflows yet. Click Create Workflow to add your first rule.
              </div>
            ) : (
              workflows.map((wf) => (
              <div
                key={wf.id}
                onClick={() => {
                  setSelectedId(wf.id);
                  setTestResults(null);
                }}
                className={cn(
                  'p-4 cursor-pointer transition-colors',
                  selected?.id === wf.id
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {wf.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {wf.description}
                    </p>
                  </div>
                  <div onClick={(e) => e.stopPropagation()}>
                    <Switch
                      checked={wf.enabled}
                      label={`Toggle ${wf.name}`}
                      onCheckedChange={(enabled) => {
                        saveWorkflow.mutate({ ...wf, enabled });
                        pushToast({ title: `${wf.name} ${enabled ? 'activated' : 'paused'}` });
                      }}
                    />
                  </div>
                </div>
                <div className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                  <span className="capitalize">
                    {wf.channelScope === 'all' ? 'All Channels' : wf.channelScope}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{wf.executionsCount.toLocaleString()} runs</span>
                  <span aria-hidden="true">·</span>
                  <span>Last {formatRelativeTime(wf.lastTriggeredAt)}</span>
                </div>
              </div>
            ))
            )}
          </div>

          {/* Right Visual Builder Canvas */}
          {selected && (
            <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                <div>
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {selected.name}
                    </h3>
                    <StatusIndicator
                      tone={selected.enabled ? 'success' : 'neutral'}
                      label={selected.enabled ? 'Active' : 'Draft'}
                    />
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Scope: {selected.channelScope === 'all' ? 'All Channels' : selected.channelScope} ·{' '}
                    {selected.steps.length} nodes
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setTestPanelOpen((v) => !v)}
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    Test Simulator
                    <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', testPanelOpen && 'rotate-180')} />
                  </Button>
                </div>
              </div>

              {/* Interactive Workflow Testing Simulator */}
              {testPanelOpen && (
                <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 dark:border-blue-900/50 dark:bg-blue-950/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Simulate Inbound Event Payload
                    </p>
                    <Button size="sm" onClick={runSimulation}>
                      <Play className="h-3.5 w-3.5" />
                      Execute Test
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Channel
                      </label>
                      <Select
                        className="h-8 text-xs"
                        value={testChannel}
                        onChange={(e) => setTestChannel(e.target.value as ChannelType)}
                      >
                        <option value="whatsapp">WhatsApp</option>
                        <option value="instagram">Instagram</option>
                        <option value="facebook">Messenger</option>
                        <option value="telegram">Telegram</option>
                        <option value="tiktok">TikTok</option>
                        <option value="linkedin">LinkedIn</option>
                        <option value="webchat">Web Chat</option>
                      </Select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Contact Name
                      </label>
                      <Input
                        className="h-8 text-xs"
                        placeholder="e.g. Customer Name"
                        value={testContactName}
                        onChange={(e) => setTestContactName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Contact Tag
                      </label>
                      <Input
                        className="h-8 text-xs"
                        placeholder="e.g. VIP"
                        value={testContactTag}
                        onChange={(e) => setTestContactTag(e.target.value)}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Sample Customer Message
                    </label>
                    <Input
                      className="h-8 text-xs"
                      placeholder="Enter sample customer message..."
                      value={testMessage}
                      onChange={(e) => setTestMessage(e.target.value)}
                    />
                  </div>
                  {testResults && (
                    <div className="space-y-1.5 pt-2 border-t border-blue-200/70 dark:border-blue-900/50">
                      {testResults.map((res, i) => (
                        <div
                          key={i}
                          className="flex items-center justify-between text-xs rounded-md bg-white/80 dark:bg-slate-900/80 px-3 py-1.5 border border-slate-200/70 dark:border-slate-800"
                        >
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {i + 1}. {res.stepTitle}
                          </span>
                          <StatusIndicator
                            tone={res.passed ? 'success' : 'warning'}
                            label={res.outcome}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Visual Step Nodes */}
              <div className="space-y-2 max-w-xl mx-auto py-2">
                {selected.steps.map((step, idx) => (
                  <div key={step.id} className="flex flex-col items-center">
                    <div className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span
                          className={cn(
                            'text-[11px] font-mono font-semibold uppercase tracking-wide',
                            step.kind === 'trigger'
                              ? 'text-blue-600 dark:text-blue-400'
                              : step.kind === 'condition'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          )}
                        >
                          {idx + 1}. {step.kind}
                        </span>
                        <p className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {step.title}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {step.detail}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveStep(idx, -1)}
                          aria-label="Move node up"
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === selected.steps.length - 1}
                          onClick={() => handleMoveStep(idx, 1)}
                          aria-label="Move node down"
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        {selected.steps.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveStep(step.id)}
                            aria-label={`Remove ${step.title}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    {idx < selected.steps.length - 1 && (
                      <ArrowDown className="h-4 w-4 text-slate-300 dark:text-slate-700 my-1.5" />
                    )}
                  </div>
                ))}
              </div>

              {/* Structured Trigger / Condition / Action Builder */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Add Trigger, Condition, or Action Node
                  </p>
                  <Select
                    className="w-36 h-8 text-xs"
                    value={newStepKind}
                    onChange={(e) => setNewStepKind(e.target.value as AutomationStep['kind'])}
                  >
                    <option value="trigger">Trigger</option>
                    <option value="condition">Condition</option>
                    <option value="action">Action</option>
                  </Select>
                </div>

                {newStepKind === 'trigger' && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <Select
                      className="sm:col-span-3"
                      value={triggerChoice}
                      onChange={(e) => setTriggerChoice(e.target.value)}
                    >
                      {TRIGGER_TEMPLATES.map((t) => (
                        <option key={t.title} value={t.title}>
                          {t.title} — {t.detail}
                        </option>
                      ))}
                    </Select>
                    <Button type="button" onClick={handleAddStep}>
                      <Plus className="h-4 w-4" /> Add Trigger
                    </Button>
                  </div>
                )}

                {newStepKind === 'condition' && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <Select value={condField} onChange={(e) => setCondField(e.target.value)}>
                      <option value="channel">Channel</option>
                      <option value="contact.tag">Contact Tag</option>
                      <option value="message.text">Message Text</option>
                    </Select>
                    <Select value={condOperator} onChange={(e) => setCondOperator(e.target.value)}>
                      <option value="equals">Equals</option>
                      <option value="contains">Contains</option>
                      <option value="not_equals">Does Not Equal</option>
                    </Select>
                    <Input
                      placeholder="Value (e.g. VIP, whatsapp, refund)"
                      value={condValue}
                      onChange={(e) => setCondValue(e.target.value)}
                    />
                    <Button type="button" onClick={handleAddStep} disabled={!condValue.trim()}>
                      <Plus className="h-4 w-4" /> Add Condition
                    </Button>
                  </div>
                )}

                {newStepKind === 'action' && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                    <Select
                      value={actionType}
                      onChange={(e) => {
                        const next = e.target.value;
                        setActionType(next);
                        const tpl = ACTION_TEMPLATES.find((a) => a.title === next);
                        if (tpl) setActionParam(tpl.defaultDetail);
                      }}
                    >
                      {ACTION_TEMPLATES.map((a) => (
                        <option key={a.title} value={a.title}>
                          {a.title}
                        </option>
                      ))}
                    </Select>
                    {actionType === 'Assign to Team' ? (
                      <Select
                        className="sm:col-span-2"
                        value={actionParam}
                        onChange={(e) => setActionParam(e.target.value)}
                      >
                        {teams.map((t) => (
                          <option key={t.id} value={t.name}>
                            {t.name}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        className="sm:col-span-2"
                        placeholder="Action parameter or reply template..."
                        value={actionParam}
                        onChange={(e) => setActionParam(e.target.value)}
                      />
                    )}
                    <Button type="button" onClick={handleAddStep} disabled={!actionParam.trim()}>
                      <Plus className="h-4 w-4" /> Add Action
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Audit trail of automated workflow runs and simulator tests.
            </p>
            <select
              aria-label="Filter execution status"
              value={historyFilter}
              onChange={(e) =>
                setHistoryFilter(e.target.value as 'all' | AutomationExecution['status'])
              }
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">All Statuses</option>
              <option value="Executed">Executed</option>
              <option value="Skipped">Skipped</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          <DataTable
            data={filteredExecutions}
            columns={historyColumns}
            rowKey={(ex) => ex.id}
            emptyState={
              <EmptyState
                icon={History}
                title="No matching workflow runs"
                description="Run a simulation in the Visual Workflow Editor or clear your status filter."
              />
            }
          />
        </div>
      )}

      {/* Create Workflow Dialog */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Automation Workflow"
        description="Choose a channel scope and entry trigger to start building your rule."
      >
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Workflow Name
            </label>
            <Input
              placeholder="e.g. Refund Request Escalation"
              value={wfName}
              onChange={(e) => setWfName(e.target.value)}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Description
            </label>
            <Textarea
              rows={2}
              placeholder="Briefly describe what this automation handles..."
              value={wfDesc}
              onChange={(e) => setWfDesc(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Channel Scope
              </label>
              <Select
                value={wfScope}
                onChange={(e) => setWfScope(e.target.value as ChannelType | 'all')}
              >
                <option value="all">All Channels</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="facebook">Messenger</option>
                <option value="telegram">Telegram</option>
                <option value="tiktok">TikTok</option>
                <option value="linkedin">LinkedIn</option>
                <option value="webchat">Web Chat</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Entry Trigger
              </label>
              <Select value={wfTrigger} onChange={(e) => setWfTrigger(e.target.value)}>
                {TRIGGER_TEMPLATES.map((t) => (
                  <option key={t.title} value={t.title}>
                    {t.title}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreateWorkflow} disabled={!wfName.trim()}>
              Create Workflow
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
