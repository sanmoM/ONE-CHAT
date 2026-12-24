import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  MessageSquareText,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { authApi } from '@/services/apiClient';
import { useAppStore } from '@/store/useAppStore';

const setupSchema = z.object({
  fullName: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid work email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const loginSchema = z.object({
  email: z.string().email('Enter a valid work email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const registerSchema = z.object({
  fullName: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid work email address'),
  company: z.string().min(2, 'Enter your workspace or company name'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const forgotSchema = z.object({
  email: z.string().email('Enter a valid work email address'),
});

const otpSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit verification code'),
});

const resetSchema = z
  .object({
    password: z.string().min(8, 'New password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

interface AuthScreenProps {
  initialResetToken?: string | null;
  onResetTokenConsumed?: () => void;
}

export function AuthScreen({ initialResetToken, onResetTokenConsumed }: AuthScreenProps = {}) {
  const {
    authMode,
    setAuthMode,
    signInDemo,
    setActiveWorkspaceId,
    theme,
    toggleTheme,
    pushToast,
  } = useAppStore();

  const [showPass, setShowPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [require2faChallenge, setRequire2faChallenge] = useState(false);
  const [challengeToken, setChallengeToken] = useState<string | undefined>(undefined);
  const [requiresSetup, setRequiresSetup] = useState<boolean>(false);
  const [checkingStatus, setCheckingStatus] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [resetToken, setResetToken] = useState<string>(initialResetToken || '');
  const [resetTokenStatus, setResetTokenStatus] = useState<
    'idle' | 'checking' | 'valid' | 'invalid'
  >(initialResetToken ? 'checking' : 'idle');
  const [resetEmailMasked, setResetEmailMasked] = useState('');
  const [resetTokenError, setResetTokenError] = useState('');
  const [resetLinkSent, setResetLinkSent] = useState(false);
  const [previewResetUrl, setPreviewResetUrl] = useState('');

  const switchMode = (nextMode: typeof authMode) => {
    setBannerError('');
    setBannerSuccess('');
    if (nextMode !== 'forgot-password') {
      setResetLinkSent(false);
      setPreviewResetUrl('');
    }
    if (nextMode !== 'reset-password' && initialResetToken) {
      setResetToken('');
      setResetTokenStatus('idle');
      setResetEmailMasked('');
      setResetTokenError('');
      onResetTokenConsumed?.();
    }
    setAuthMode(nextMode);
  };

  useEffect(() => {
    if (!initialResetToken) return;
    let mounted = true;
    setResetToken(initialResetToken);
    setResetTokenStatus('checking');
    setResetTokenError('');
    setBannerError('');
    setBannerSuccess('');
    setAuthMode('reset-password');
    authApi
      .validateResetToken(initialResetToken)
      .then((res) => {
        if (!mounted) return;
        if (res.valid) {
          setResetEmailMasked(res.emailMasked || '');
          setResetTokenStatus('valid');
        } else {
          setResetTokenStatus('invalid');
          setResetTokenError(res.message || 'This reset link is invalid or has expired.');
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setResetTokenStatus('invalid');
        setResetTokenError(
          err instanceof Error ? err.message : 'This reset link is invalid or has expired.'
        );
      });
    return () => {
      mounted = false;
    };
  }, [initialResetToken, setAuthMode]);

  useEffect(() => {
    let mounted = true;
    authApi
      .getStatus()
      .then((res) => {
        if (!mounted) return;
        setRequiresSetup(Boolean(res.requiresSetup));
      })
      .catch((err) => {
        if (!mounted) return;
        setRequiresSetup(false);
        setBannerError(
          err instanceof Error
            ? err.message
            : 'Unable to reach backend authentication service.'
        );
      })
      .finally(() => {
        if (mounted) setCheckingStatus(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const setupForm = useForm<z.infer<typeof setupSchema>>({
    resolver: zodResolver(setupSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
    },
  });

  const loginForm = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const registerForm = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', company: '', password: '' },
  });

  const forgotForm = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: pendingEmail },
  });

  const twoFactorForm = useForm<z.infer<typeof otpSchema>>({
    resolver: zodResolver(otpSchema),
    defaultValues: { code: '' },
  });

  const resetForm = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const handleSetupOwner = setupForm.handleSubmit(async (values) => {
    setBannerError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const res = await authApi.setupOwner(values);
      if (res.user.workspaceId) {
        setActiveWorkspaceId(res.user.workspaceId);
      }
      setRequiresSetup(false);
      signInDemo(
        res.user.email,
        res.user.name,
        res.token,
        res.user.id,
        res.user.role,
        res.user.permissions
      );
      pushToast({
        title: 'Workspace owner account created',
        description: `Signed in as ${res.user.name}`,
        variant: 'success',
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to claim workspace owner account.');
    } finally {
      setSubmitting(false);
    }
  });

  const handleLogin = loginForm.handleSubmit(async (values) => {
    setBannerError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const res = await authApi.login({
        email: values.email,
        password: values.password,
        requestTwoFactor: require2faChallenge,
      });
      setPendingEmail(values.email);
      if (res.requiresTwoFactor) {
        setChallengeToken(res.token);
        setAuthMode('two-factor');
        return;
      }
      if (res.user.workspaceId) {
        setActiveWorkspaceId(res.user.workspaceId);
      }
      signInDemo(
        res.user.email || values.email,
        res.user.name,
        res.token,
        res.user.id,
        res.user.role,
        res.user.permissions
      );
      pushToast({
        title: 'Signed in to RelayDesk',
        description: `Welcome back, ${res.user.name || values.email}`,
        variant: 'success',
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  });

  const handleTwoFactor = twoFactorForm.handleSubmit(async (values) => {
    setBannerError('');
    setSubmitting(true);
    try {
      const res = await authApi.verifyTwoFactor(values.code, challengeToken);
      if (res.user?.workspaceId) {
        setActiveWorkspaceId(res.user.workspaceId);
      }
      signInDemo(
        res.user?.email || pendingEmail,
        res.user?.name,
        res.token,
        res.user?.id,
        res.user?.role,
        res.user?.permissions
      );
      pushToast({
        title: '2FA verified',
        description: 'Protected workspace unlocked.',
        variant: 'success',
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setSubmitting(false);
    }
  });

  const handleRegister = registerForm.handleSubmit(async (values) => {
    setBannerError('');
    setBannerSuccess('');
    setSubmitting(true);
    try {
      const res = await authApi.register(values);
      if (res.user?.workspaceId) {
        setActiveWorkspaceId(res.user.workspaceId);
      }
      setRequiresSetup(false);
      if (res.token) {
        signInDemo(
          res.user?.email || values.email,
          res.user?.name || values.fullName,
          res.token,
          res.user?.id,
          res.user?.role,
          res.user?.permissions
        );
        pushToast({
          title: 'Account created',
          description: res.message,
          variant: 'success',
        });
      } else {
        setPendingEmail(values.email);
        setAuthMode('login');
        setBannerSuccess(res.message);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Unable to register workspace account.');
    } finally {
      setSubmitting(false);
    }
  });

  const sendResetLink = async (email: string) => {
    setBannerError('');
    setBannerSuccess('');
    setPreviewResetUrl('');
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword(email);
      setPendingEmail(email);
      setResetLinkSent(true);
      setBannerSuccess(res.message);
      if (res.previewResetUrl) {
        setPreviewResetUrl(res.previewResetUrl);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to send password reset link.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgot = forgotForm.handleSubmit(async (values) => {
    await sendResetLink(values.email);
  });

  const handleOpenPreviewResetLink = () => {
    if (!previewResetUrl) return;
    try {
      const parsed = new URL(previewResetUrl, window.location.origin);
      const token = parsed.searchParams.get('reset_token');
      if (!token) {
        setBannerError('Preview reset link did not include a valid reset token.');
        return;
      }
      setBannerError('');
      setBannerSuccess('');
      setResetLinkSent(false);
      setPreviewResetUrl('');
      setResetToken(token);
      setResetTokenStatus('checking');
      setResetTokenError('');
      setAuthMode('reset-password');
      authApi
        .validateResetToken(token)
        .then((res) => {
          if (res.valid) {
            setResetEmailMasked(res.emailMasked || '');
            setResetTokenStatus('valid');
          } else {
            setResetTokenStatus('invalid');
            setResetTokenError(res.message || 'This reset link is invalid or has expired.');
          }
        })
        .catch((err) => {
          setResetTokenStatus('invalid');
          setResetTokenError(
            err instanceof Error ? err.message : 'This reset link is invalid or has expired.'
          );
        });
    } catch {
      setBannerError('Unable to parse preview reset link.');
    }
  };

  const handleReset = resetForm.handleSubmit(async (values) => {
    if (!resetToken) {
      setBannerError('Missing password reset token. Please request a new reset link.');
      return;
    }
    setBannerError('');
    setSubmitting(true);
    try {
      const res = await authApi.resetPassword({
        token: resetToken,
        password: values.password,
      });
      setResetToken('');
      setResetTokenStatus('idle');
      setResetEmailMasked('');
      resetForm.reset();
      onResetTokenConsumed?.();
      if (res.user.workspaceId) {
        setActiveWorkspaceId(res.user.workspaceId);
      }
      signInDemo(
        res.user.email,
        res.user.name,
        res.token,
        res.user.id,
        res.user.role,
        res.user.permissions
      );
      pushToast({
        title: 'Password updated',
        description: 'Your password has been reset and you are signed in.',
        variant: 'success',
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to reset password.');
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-6 lg:p-10">
      <div className="flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <MessageSquareText className="h-5 w-5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
            RelayDesk
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={toggleTheme}>
          {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          <span>{theme === 'light' ? 'Dark' : 'Light'}</span>
        </Button>
      </div>

      <div className="w-full max-w-md mx-auto my-8 rounded-xl border border-slate-200 bg-white p-7 dark:border-slate-800 dark:bg-slate-900">
        {bannerError && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{bannerError}</span>
          </div>
        )}
        {bannerSuccess && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{bannerSuccess}</span>
          </div>
        )}

        {authMode === 'login' && requiresSetup && !checkingStatus && (
          <>
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 mb-2">
              <ShieldCheck className="h-5 w-5" />
              <span className="text-xs font-semibold">Initial Workspace Setup</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Claim your Workspace Owner account
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Set the primary administrator credentials to secure your RelayDesk database and unlock the inbox.
            </p>
            <form onSubmit={handleSetupOwner} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9"
                    placeholder="Enter your full name"
                    {...setupForm.register('fullName')}
                  />
                </div>
                {setupForm.formState.errors.fullName && (
                  <p className="mt-1 text-xs text-red-600">{setupForm.formState.errors.fullName.message}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Owner Work Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9"
                    type="email"
                    placeholder="owner@yourcompany.com"
                    {...setupForm.register('email')}
                  />
                </div>
                {setupForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-600">{setupForm.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Choose Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9 pr-10"
                    type={showPass ? 'text' : 'password'}
                    placeholder="Min. 8 characters"
                    {...setupForm.register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {setupForm.formState.errors.password && (
                  <p className="mt-1 text-xs text-red-600">{setupForm.formState.errors.password.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Creating Owner Account...' : 'Create Owner & Enter Workspace'}
              </Button>
            </form>
          </>
        )}

        {authMode === 'login' && (!requiresSetup || checkingStatus) && (
          <>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Sign in to your workspace
            </h1>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
              Manage WhatsApp, Instagram, Messenger, Telegram, and live chat from one inbox.
            </p>
            <form onSubmit={handleLogin} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9"
                    type="email"
                    placeholder="you@company.com"
                    {...loginForm.register('email')}
                  />
                </div>
                {loginForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-600">{loginForm.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot-password')}
                    className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    className="pl-9 pr-10"
                    type={showPass ? 'text' : 'password'}
                    placeholder="Enter your password"
                    {...loginForm.register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {loginForm.formState.errors.password && (
                  <p className="mt-1 text-xs text-red-600">{loginForm.formState.errors.password.message}</p>
                )}
              </div>

              <Checkbox
                checked={require2faChallenge}
                onCheckedChange={setRequire2faChallenge}
                label="Prompt Two-Factor Authentication (2FA) step"
              />

              <Button type="submit" className="w-full" disabled={submitting || checkingStatus}>
                {submitting ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>

            <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800">
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                New to RelayDesk?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                >
                  Create workspace account
                </button>
              </p>
            </div>
          </>
        )}

        {authMode === 'two-factor' && (
          <>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 mb-4 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
            </button>
            <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 mb-2">
              <ShieldCheck className="h-5 w-5" />
              <span className="text-xs font-semibold">Two-Factor Authentication</span>
            </div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Enter authenticator code
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Enter a 6-digit verification code for {pendingEmail}.
            </p>
            <form onSubmit={handleTwoFactor} className="mt-5 space-y-4">
              <div>
                <Input
                  className="font-mono tracking-[0.35em] text-center text-base tabular-nums"
                  maxLength={6}
                  placeholder="123456"
                  {...twoFactorForm.register('code')}
                />
                {twoFactorForm.formState.errors.code && (
                  <p className="mt-1 text-xs text-red-600">{twoFactorForm.formState.errors.code.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Verifying...' : 'Verify & Unlock Dashboard'}
              </Button>
            </form>
          </>
        )}

        {authMode === 'register' && (
          <>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 mb-4 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
            </button>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Create your account
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Start your 14-day multi-channel workspace trial.
            </p>
            <form onSubmit={handleRegister} className="mt-5 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input className="pl-9" placeholder="Full name" {...registerForm.register('fullName')} />
                </div>
                {registerForm.formState.errors.fullName && (
                  <p className="mt-1 text-xs text-red-600">{registerForm.formState.errors.fullName.message}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Work Email
                </label>
                <Input type="email" placeholder="you@company.com" {...registerForm.register('email')} />
                {registerForm.formState.errors.email && (
                  <p className="mt-1 text-xs text-red-600">{registerForm.formState.errors.email.message}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Company / Workspace Name
                </label>
                <Input placeholder="Your company or workspace" {...registerForm.register('company')} />
                {registerForm.formState.errors.company && (
                  <p className="mt-1 text-xs text-red-600">{registerForm.formState.errors.company.message}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Password
                </label>
                <div className="relative">
                  <Input
                    type={showPass ? 'text' : 'password'}
                    className="pr-10"
                    placeholder="Min. 8 characters"
                    {...registerForm.register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass(!showPass)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {registerForm.formState.errors.password && (
                  <p className="mt-1 text-xs text-red-600">{registerForm.formState.errors.password.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Creating account...' : 'Create Workspace Account'}
              </Button>
            </form>
          </>
        )}

        {authMode === 'forgot-password' && (
          <>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 mb-4 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
            </button>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Forgot your password?
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Enter your account email and we will send you a password reset link.
            </p>
            {!resetLinkSent ? (
              <form onSubmit={handleForgot} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Account Email
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      className="pl-9"
                      type="email"
                      placeholder="you@company.com"
                      {...forgotForm.register('email')}
                    />
                  </div>
                  {forgotForm.formState.errors.email && (
                    <p className="mt-1 text-xs text-red-600">
                      {forgotForm.formState.errors.email.message}
                    </p>
                  )}
                </div>
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Sending Reset Link...' : 'Send Reset Password Link'}
                </Button>
              </form>
            ) : (
              <div className="mt-5 space-y-3">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                  Requested for{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {pendingEmail}
                  </span>
                  . Reset links are single-use and expire after 30 minutes.
                </div>
                {previewResetUrl && (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full border-blue-200 text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40"
                    onClick={handleOpenPreviewResetLink}
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>Open Reset Link (Preview Mode)</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={submitting}
                  onClick={() => sendResetLink(pendingEmail)}
                >
                  {submitting ? 'Resending...' : 'Resend Reset Password Link'}
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setResetLinkSent(false);
                    setPreviewResetUrl('');
                    setBannerSuccess('');
                    setBannerError('');
                  }}
                  className="w-full text-center text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                >
                  Use a different email address
                </button>
              </div>
            )}
          </>
        )}

        {authMode === 'reset-password' && (
          <>
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-200 mb-4 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
            </button>
            {resetTokenStatus === 'checking' && (
              <div className="py-8 flex flex-col items-center gap-2 text-slate-500 dark:text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                <p className="text-sm">Validating your password reset link...</p>
              </div>
            )}
            {resetTokenStatus === 'invalid' && (
              <div className="space-y-4">
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {resetTokenError || 'This password reset link is invalid or has expired.'}
                  </span>
                </div>
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => switchMode('forgot-password')}
                >
                  Request a New Reset Link
                </Button>
              </div>
            )}
            {resetTokenStatus !== 'checking' && resetTokenStatus !== 'invalid' && (
              <>
                <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 mb-3">
                  <CheckCircle2 className="h-4 w-4" />
                  <span className="text-xs font-medium">
                    Reset link verified
                    {resetEmailMasked ? ` for ${resetEmailMasked}` : ''}
                  </span>
                </div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  Choose a new password
                </h1>
                <form onSubmit={handleReset} className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      New Password
                    </label>
                    <div className="relative">
                      <Input
                        type={showPass ? 'text' : 'password'}
                        className="pr-10"
                        placeholder="Min. 8 characters"
                        {...resetForm.register('password')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        aria-label="Toggle new password visibility"
                        className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {resetForm.formState.errors.password && (
                      <p className="mt-1 text-xs text-red-600">
                        {resetForm.formState.errors.password.message}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <Input
                        type={showConfirmPass ? 'text' : 'password'}
                        className="pr-10"
                        placeholder="Re-enter your new password"
                        {...resetForm.register('confirmPassword')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPass(!showConfirmPass)}
                        aria-label="Toggle confirm password visibility"
                        className="absolute right-3 top-3 text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showConfirmPass ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                    {resetForm.formState.errors.confirmPassword && (
                      <p className="mt-1 text-xs text-red-600">
                        {resetForm.formState.errors.confirmPassword.message}
                      </p>
                    )}
                  </div>
                  <Button type="submit" className="w-full" disabled={submitting || !resetToken}>
                    {submitting ? 'Saving...' : 'Save Password & Enter Workspace'}
                  </Button>
                </form>
              </>
            )}
          </>
        )}
      </div>

      <p className="text-center text-xs text-slate-400 dark:text-slate-500">
        RelayDesk · Omnichannel Messaging Operations
      </p>
    </div>
  );
}
