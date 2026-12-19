import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Plus,
  Radio,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { Dialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/checkbox';
import {
  useCreateWorkspaceMutation,
  useInviteAgentMutation,
  useWorkspacesQuery,
} from '@/hooks/useQueries';
import { useAppStore } from '@/store/useAppStore';
import { ChannelType } from '@/types';
import { CHANNEL_META, ChannelIcon } from '@/components/shared/ChannelMark';
import { cn } from '@/lib/utils';

const wsSchema = z.object({
  name: z.string().min(2, 'Workspace name must be at least 2 characters'),
  slug: z.string().min(2, 'Slug is required'),
  industry: z.string().min(2, 'Select a business type'),
  timezone: z.string().min(2),
});

const BUSINESS_TYPES = [
  { value: 'E-Commerce & Retail', label: 'E-Commerce & Retail', description: 'Orders, shipping updates, VIP concierge' },
  { value: 'SaaS & Technology', label: 'SaaS & Technology', description: 'Product onboarding, technical support, billing' },
  { value: 'Agency & Services', label: 'Agency & Services', description: 'Multi-brand social inbox and client escalation' },
  { value: 'Logistics & Freight', label: 'Logistics & Freight', description: 'Customs, dispatch tracking, SLA queues' },
];

export function WorkspaceOnboardingModal() {
  const {
    onboardingOpen,
    setOnboardingOpen,
    workspaceSelectorOpen,
    setWorkspaceSelectorOpen,
    activeWorkspaceId,
    setActiveWorkspaceId,
    pushToast,
  } = useAppStore();

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [selectedChannel, setSelectedChannel] = useState<ChannelType>('whatsapp');
  const [inviteEmail, setInviteEmail] = useState('');
  const [invitedList, setInvitedList] = useState<string[]>([]);

  const { data: workspaces = [] } = useWorkspacesQuery();
  const createWorkspace = useCreateWorkspaceMutation();
  const inviteAgent = useInviteAgentMutation();

  const form = useForm<z.infer<typeof wsSchema>>({
    resolver: zodResolver(wsSchema),
    defaultValues: {
      name: '',
      slug: '',
      industry: 'E-Commerce & Retail',
      timezone: 'UTC',
    },
  });

  const handleAddInvite = () => {
    const email = inviteEmail.trim();
    if (!email || !email.includes('@') || invitedList.includes(email)) return;
    setInvitedList((prev) => [...prev, email]);
    setInviteEmail('');
  };

  const handleFinish = async () => {
    const values = form.getValues();
    const created = await createWorkspace.mutateAsync({
      name: values.name,
      slug: values.slug,
      industry: values.industry,
      timezone: values.timezone,
      plan: 'Starter',
    });

    for (const email of invitedList) {
      await inviteAgent.mutateAsync({
        name: email.split('@')[0] || 'Teammate',
        email,
        role: 'Agent',
        team: 'Customer Operations',
      });
    }

    setActiveWorkspaceId(created.id);
    setOnboardingOpen(false);
    setStep(1);
    setInvitedList([]);
    pushToast({
      title: `Workspace "${created.name}" ready`,
      description: `${CHANNEL_META[selectedChannel].label} configured as primary channel.`,
      variant: 'success',
    });
  };

  const progressPct = Math.round((step / 5) * 100);

  return (
    <>
      {/* Workspace Selection Modal */}
      <Dialog
        open={workspaceSelectorOpen}
        onClose={() => setWorkspaceSelectorOpen(false)}
        title="Select Workspace"
        description="Switch between your active organization workspaces or launch a new setup."
        maxWidth="max-w-lg"
      >
        <div className="space-y-3">
          {workspaces.map((ws) => {
            const active = ws.id === activeWorkspaceId;
            return (
              <button
                key={ws.id}
                type="button"
                onClick={() => {
                  setActiveWorkspaceId(ws.id);
                  setWorkspaceSelectorOpen(false);
                  pushToast({ title: `Switched to ${ws.name}` });
                }}
                className={cn(
                  'w-full flex items-center justify-between gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer',
                  active
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                )}
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {ws.name}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {ws.industry} · {ws.memberCount} members · {ws.plan}
                  </p>
                </div>
                {active && <CheckCircle2 className="h-4 w-4 text-blue-600 shrink-0" />}
              </button>
            );
          })}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                setWorkspaceSelectorOpen(false);
                setOnboardingOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Create New Workspace
            </Button>
          </div>
        </div>
      </Dialog>

      {/* 5-Step Onboarding & Workspace Creation Wizard */}
      <Dialog
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        title="Workspace & Onboarding Wizard"
        description={`Step ${step} of 5 · Setup progress ${progressPct}%`}
        maxWidth="max-w-xl"
      >
        {/* Setup Progress Indicator */}
        <div className="mb-5 space-y-2.5">
          <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="grid grid-cols-5 gap-1.5 text-[11px] text-center">
            {[
              { n: 1, label: 'Business' },
              { n: 2, label: 'Profile' },
              { n: 3, label: 'Channel' },
              { n: 4, label: 'Team' },
              { n: 5, label: 'Complete' },
            ].map((item) => (
              <span
                key={item.n}
                className={cn(
                  'py-1 rounded font-medium',
                  step === item.n
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : step > item.n
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400'
                )}
              >
                {item.n}. {item.label}
              </span>
            ))}
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Select your business type to tailor default inbox workflows:
            </p>
            <RadioGroup
              name="businessType"
              value={form.watch('industry')}
              onValueChange={(val) => form.setValue('industry', val)}
              options={BUSINESS_TYPES}
            />
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="ghost" onClick={() => setOnboardingOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={() => setStep(2)}>
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <form onSubmit={form.handleSubmit(() => setStep(3))} className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Workspace Name</label>
              <Input
                placeholder="e.g. Support Operations"
                {...form.register('name')}
                onChange={(e) => {
                  form.setValue('name', e.target.value);
                  form.setValue(
                    'slug',
                    e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
                  );
                }}
              />
              {form.formState.errors.name && (
                <p className="mt-1 text-xs text-red-600">{form.formState.errors.name.message}</p>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Workspace Slug</label>
                <Input className="font-mono text-xs" placeholder="support-operations" {...form.register('slug')} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Operating Timezone</label>
                <Select {...form.register('timezone')}>
                  <option value="UTC">UTC</option>
                  <option value="America/New_York">America/New_York (EST)</option>
                  <option value="Europe/London">Europe/London (GMT)</option>
                  <option value="Europe/Berlin">Europe/Berlin (CET)</option>
                  <option value="Asia/Dhaka">Asia/Dhaka (BST)</option>
                  <option value="Asia/Tokyo">Asia/Tokyo (JST)</option>
                </Select>
              </div>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button type="submit">
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </form>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Choose your initial channel connection. Additional channels can be linked anytime.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {(Object.keys(CHANNEL_META) as ChannelType[]).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setSelectedChannel(ch)}
                  className={cn(
                    'flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors cursor-pointer',
                    selectedChannel === ch
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/60'
                  )}
                >
                  <ChannelIcon channel={ch} className="h-4 w-4" />
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {CHANNEL_META[ch].label}
                  </span>
                </button>
              ))}
            </div>
            {selectedChannel === 'tiktok' && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Note: TikTok messaging requires approved TikTok Business Messaging API access.
              </p>
            )}
            {selectedChannel === 'telegram' && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Note: Telegram connects via official BotFather tokens (personal accounts unsupported).
              </p>
            )}
            {selectedChannel === 'linkedin' && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Note: LinkedIn Messaging requires a verified LinkedIn Organization Page and Community Management / Organization Messaging API permissions.
              </p>
            )}
            <div className="flex justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button type="button" onClick={() => setStep(4)}>
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium mb-1">Invite Team Members</label>
              <div className="flex gap-2">
                <Input
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddInvite())}
                  placeholder="teammate@company.com"
                />
                <Button type="button" variant="outline" onClick={handleAddInvite}>
                  <UserPlus className="h-4 w-4" /> Add
                </Button>
              </div>
            </div>
            {invitedList.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {invitedList.map((email) => (
                  <span
                    key={email}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    {email}
                  </span>
                ))}
              </div>
            )}
            <div className="flex justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setStep(3)}>
                Back
              </Button>
              <Button type="button" onClick={() => setStep(5)}>
                Review Setup <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-900/50 dark:bg-emerald-950/30 flex items-start gap-3">
              <Sparkles className="h-5 w-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Workspace configuration complete
                </h3>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Review your workspace summary below and launch into the Unified Inbox.
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="p-3 flex justify-between">
                <span className="text-slate-500 flex items-center gap-1.5"><Building2 className="h-3.5 w-3.5" /> Workspace</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">{form.getValues('name')}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-slate-500">Business Type</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{form.getValues('industry')}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-slate-500 flex items-center gap-1.5"><Radio className="h-3.5 w-3.5" /> Primary Channel</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">{CHANNEL_META[selectedChannel].label}</span>
              </div>
              <div className="p-3 flex justify-between">
                <span className="text-slate-500">Pending Invites</span>
                <span className="font-mono tabular-nums">{invitedList.length}</span>
              </div>
            </div>

            <div className="flex justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setStep(4)}>
                Back
              </Button>
              <Button type="button" onClick={handleFinish} disabled={createWorkspace.isPending}>
                <Check className="h-4 w-4" />
                {createWorkspace.isPending ? 'Creating...' : 'Complete & Launch Workspace'}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
