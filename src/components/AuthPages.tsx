import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Landmark,
  Loader2,
  Lock,
  Mail,
  QrCode,
  ShieldCheck,
  User,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  confirmPasswordReset,
  loginWithEmailPassword,
  registerWithEmailPassword,
  requestPasswordReset,
  setupFirstAdmin,
  type CommercialRegisterPayload,
} from '../lib/firebase.ts';
import { buildUpiUri, formatINR, validateGSTIN } from '../shared/gst.ts';
import { SUBSCRIPTION_PLANS, type BillingCycle, type PlanId } from '../shared/plans.ts';
import { QrCodeCanvas } from './QrCodeCanvas.tsx';
import { Button, Card, Input } from './ui/primitives.tsx';

const BrandHeader: React.FC<{ onBack?: () => void; backLabel?: string }> = ({ onBack, backLabel = 'Back to Home' }) => (
  <div className="flex items-center justify-between gap-4">
    <div className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 6h16M4 12h10M4 18h14" />
        </svg>
      </span>
      <span>VyaparFlow</span>
    </div>
    {onBack && (
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>{backLabel}</span>
      </button>
    )}
  </div>
);

export const AdminSetupPage: React.FC<{
  onComplete: () => void;
}> = ({ onComplete }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  const gstCheck = useMemo(() => (gstin.trim() ? validateGSTIN(gstin.trim()) : null), [gstin]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Enter your full name.');
      return;
    }
    if (businessName.trim().length < 2) {
      toast.error('Enter your business or organization name.');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    if (gstin.trim() && gstCheck && !gstCheck.valid) {
      toast.error(gstCheck.error || 'Enter a valid 15-character GSTIN or leave blank.');
      return;
    }
    setBusy(true);
    try {
      await setupFirstAdmin({
        name: name.trim(),
        email: email.trim(),
        password,
        businessName: businessName.trim(),
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : undefined,
        city: city.trim() || 'Bengaluru',
      });
      toast.success('Admin account created.');
      onComplete();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Admin setup failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg space-y-5">
        <BrandHeader />
        <Card className="p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400">
              <ShieldCheck className="h-4 w-4" />
              <span>Initial Installation</span>
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Create Admin Account
            </h1>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Full Name *</label>
                <div className="relative mt-1">
                  <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    required
                    autoFocus
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Admin Name"
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">City</label>
                <Input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Bengaluru"
                  className="mt-1"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Admin Email ID *</label>
              <div className="relative mt-1">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <Input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@yourcompany.in"
                  className="pl-9"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Password (min 6 chars) *</label>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Create password"
                    className="pl-9 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Confirm Password *</label>
                <div className="relative mt-1">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="pl-9"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Organization / Business Name *</label>
                <div className="relative mt-1">
                  <Building2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="Your Company Name"
                    className="pl-9"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">GSTIN (optional)</label>
                <Input
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="29AABCA1234B1Z5"
                  className="mt-1 font-mono"
                />
              </div>
            </div>

            {gstCheck && (
              <p className={`text-xs font-medium ${gstCheck.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                {gstCheck.valid ? `Valid GSTIN · ${gstCheck.stateName} (${gstCheck.stateCode})` : gstCheck.error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{busy ? 'Creating Admin Account...' : 'Create Admin Account'}</span>
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
};

export const UserSignInPage: React.FC<{
  resetToken?: string;
  onClearResetToken?: () => void;
  onBack: () => void;
  onGoToSignup: () => void;
  onOpenClientPortal?: () => void;
}> = ({
  resetToken = '',
  onClearResetToken,
  onBack,
  onGoToSignup,
  onOpenClientPortal,
}) => {
  const [mode, setMode] = useState<'signin' | 'forgot' | 'reset'>(resetToken ? 'reset' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signInError, setSignInError] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [forgotMessage, setForgotMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignInError('');
    setBusy(true);
    try {
      await loginWithEmailPassword(email.trim(), password);
      toast.success('Signed in to your workspace');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign in failed';
      setSignInError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setForgotMessage('');
    try {
      const res = await requestPasswordReset(email.trim());
      setForgotMessage(res.message);
      toast.success('Reset link sent if your account exists.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not send reset email');
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await confirmPasswordReset(resetToken, newPassword);
      toast.success(res.message);
      setNewPassword('');
      setConfirmNewPassword('');
      onClearResetToken?.();
      setMode('signin');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Password reset failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md space-y-5">
        <BrandHeader onBack={onBack} />
        <Card className="p-6 sm:p-8 space-y-5">
          {mode === 'signin' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Sign in to VyaparFlow
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Use your registered email ID and password to access your GST billing workspace.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Email ID</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="email"
                      required
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (signInError) setSignInError('');
                      }}
                      placeholder="you@yourbusiness.in"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMessage('');
                        setSignInError('');
                        setMode('forgot');
                      }}
                      className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (signInError) setSignInError('');
                      }}
                      placeholder="Enter your password"
                      className="pl-9 pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {signInError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                  >
                    {signInError}
                  </div>
                )}

                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? 'Signing in...' : 'Sign In'}</span>
                </Button>
              </form>

              <div className="border-t border-slate-100 pt-4 text-center text-xs text-slate-500 dark:border-slate-800 space-y-2">
                <p>
                  New business user?{' '}
                  <button
                    type="button"
                    onClick={onGoToSignup}
                    className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                  >
                    Create your free account
                  </button>
                </p>
                {onOpenClientPortal && (
                  <p>
                    Paying an invoice from a supplier?{' '}
                    <button
                      type="button"
                      onClick={onOpenClientPortal}
                      className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      Open Client Portal
                    </button>
                  </p>
                )}
              </div>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Forgot password
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Enter your registered email and we will send you a secure password reset link valid for 30 minutes.
                </p>
              </div>

              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Registered Email ID</label>
                  <div className="relative mt-1">
                    <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@yourbusiness.in"
                      className="pl-9"
                    />
                  </div>
                </div>

                {forgotMessage && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                    {forgotMessage}
                  </div>
                )}

                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? 'Sending link...' : 'Send Reset Link'}</span>
                </Button>
              </form>

              <div className="text-center text-xs">
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </>
          )}

          {mode === 'reset' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Set a new password
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Choose a strong new password (at least 6 characters) for your account.
                </p>
              </div>

              <form onSubmit={handleResetSubmit} className="space-y-4">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">New Password</label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New password"
                      className="pl-9"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Confirm New Password</label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input
                      type="password"
                      required
                      minLength={6}
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                      placeholder="Confirm new password"
                      className="pl-9"
                    />
                  </div>
                </div>
                <Button type="submit" size="lg" className="w-full" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? 'Updating...' : 'Update Password'}</span>
                </Button>
              </form>

              <div className="text-center text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onClearResetToken?.();
                    setMode('signin');
                  }}
                  className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                >
                  Back to Sign In
                </button>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
};

export const UserSignupPage: React.FC<{
  initialEmail?: string;
  onBack: () => void;
  onGoToSignIn: () => void;
}> = ({ initialEmail = '', onBack, onGoToSignIn }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [gstin, setGstin] = useState('');
  const [city, setCity] = useState('Bengaluru');

  // Direct customer collection details (Bank + UPI QR)
  const [upiVpa, setUpiVpa] = useState('');
  const [upiPayeeName, setUpiPayeeName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNo, setAccountNo] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [branch, setBranch] = useState('');
  const [selectedPlan, setSelectedPlan] = useState<PlanId>('free');
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [busy, setBusy] = useState(false);

  const gstCheck = useMemo(() => (gstin.trim() ? validateGSTIN(gstin.trim()) : null), [gstin]);

  const previewUri = useMemo(() => {
    if (!upiVpa.trim()) return '';
    return buildUpiUri({
      vpa: upiVpa.trim(),
      payeeName: upiPayeeName.trim() || businessName.trim() || 'Business',
      amount: 1000,
      invoiceNumber: 'SAMPLE',
      includeAmount: false,
    });
  }, [upiVpa, upiPayeeName, businessName]);

  const handleNextStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      toast.error('Enter your full name.');
      return;
    }
    if (businessName.trim().length < 2) {
      toast.error('Enter your business trade name.');
      return;
    }
    if (password.length < 6) {
      toast.error('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }
    if (gstin.trim() && gstCheck && !gstCheck.valid) {
      toast.error(gstCheck.error || 'Enter a valid 15-character GSTIN or leave blank.');
      return;
    }
    setStep(2);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload: CommercialRegisterPayload = {
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim() || undefined,
        businessName: businessName.trim(),
        legalName: `${businessName.trim()} Pvt Ltd`,
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : '',
        city: city.trim() || 'Bengaluru',
        upiVpa: upiVpa.trim() || 'billing@okicici',
        upiPayeeName: upiPayeeName.trim() || businessName.trim(),
        bankDetails: {
          bankName: bankName.trim(),
          accountNo: accountNo.trim(),
          ifsc: ifsc.trim().toUpperCase(),
          branch: branch.trim(),
        },
        planId: selectedPlan,
        billingCycle,
      };
      await registerWithEmailPassword(payload);
      toast.success('Account created! Your workspace is ready.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl space-y-5">
        <BrandHeader onBack={onBack} />
        <Card className="p-6 sm:p-8 space-y-5">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              Step {step} of 2 · Business User Signup
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {step === 1 ? 'Create your business account' : 'Set up Bank & UPI QR collection'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {step === 1
                ? selectedPlan === 'free'
                  ? 'Start on our ₹0 Free Forever plan — no card required. Upgrade anytime.'
                  : 'Paid plans include a 14-day free trial — no card required today.'
                : 'Add your bank account and UPI ID so customers can pay directly on your invoices via Bank Transfer or UPI QR. You can update this anytime in Settings.'}
            </p>
          </div>

          {/* 2-step indicator */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { num: 1, label: '1. Account & Business' },
              { num: 2, label: '2. Bank & UPI QR' },
            ].map((s) => (
              <div
                key={s.num}
                className={`rounded-lg px-3 py-2 text-xs font-semibold border flex items-center gap-2 ${
                  step === s.num
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300'
                    : step > s.num
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border-slate-200 text-slate-400 dark:border-slate-800'
                }`}
              >
                {step > s.num && <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{s.label}</span>
              </div>
            ))}
          </div>

          {step === 1 ? (
            <form onSubmit={handleNextStep} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Full Name *</label>
                  <div className="relative mt-1">
                    <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Aarav Mehta" className="pl-9" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Mobile / Phone</label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 98450 00000" className="mt-1 font-mono" />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Work Email ID *</label>
                <div className="relative mt-1">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@yourcompany.in" className="pl-9" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Password (min 6 chars) *</label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Create password" className="pl-9" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Confirm Password *</label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input type="password" required minLength={6} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Re-enter password" className="pl-9" />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Business Trade Name *</label>
                  <div className="relative mt-1">
                    <Building2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                    <Input required value={businessName} onChange={(e) => setBusinessName(e.target.value)} placeholder="Apex Supplies" className="pl-9" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">City</label>
                  <Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Bengaluru" className="mt-1" />
                </div>
              </div>

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">15-Character GSTIN (optional)</label>
                <Input
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="29AABCA1234B1Z5"
                  className="mt-1 font-mono"
                />
                {gstCheck && (
                  <p className={`mt-1 text-xs font-medium ${gstCheck.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                    {gstCheck.valid ? `Valid GSTIN · ${gstCheck.stateName} (${gstCheck.stateCode})` : gstCheck.error}
                  </p>
                )}
              </div>

              {/* Plan Selector */}
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Choose Your Plan</label>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 text-[11px] dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => setBillingCycle('monthly')}
                      className={`rounded-md px-2.5 py-0.5 font-medium cursor-pointer ${
                        billingCycle === 'monthly'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      onClick={() => setBillingCycle('annual')}
                      className={`rounded-md px-2.5 py-0.5 font-medium cursor-pointer ${
                        billingCycle === 'annual'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                      }`}
                    >
                      Annual (2 Mo Free)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SUBSCRIPTION_PLANS.map((plan) => {
                    const active = selectedPlan === plan.id;
                    const price = billingCycle === 'annual' ? plan.annualMonthlyPriceInr : plan.monthlyPriceInr;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setSelectedPlan(plan.id)}
                        className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-indigo-600 bg-indigo-50 dark:border-indigo-500 dark:bg-indigo-950/50'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-1">
                          <span>{plan.name}</span>
                          {plan.id === 'free' && (
                            <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">₹0</span>
                          )}
                        </div>
                        <div className="mt-1 font-mono text-xs font-semibold text-indigo-600 dark:text-indigo-400 tabular-nums">
                          {plan.id === 'free' ? 'Free' : `${formatINR(price).replace(/\.00$/, '')}/mo`}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                          {plan.limits.invoicesPerMonth < 0 ? 'Unlimited inv.' : `${plan.limits.invoicesPerMonth} inv/mo`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <p className="text-xs text-slate-500">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={onGoToSignIn}
                    className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                  >
                    Sign in
                  </button>
                </p>
                <Button type="submit" size="lg">
                  <span>Continue to Bank &amp; UPI</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-8 space-y-3.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <Landmark className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>Bank Account (for NEFT / RTGS / IMPS)</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">Bank Name</label>
                      <Input value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="HDFC Bank / ICICI" className="mt-1" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">Branch</label>
                      <Input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="MG Road, Bengaluru" className="mt-1" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">Account Number</label>
                      <Input value={accountNo} onChange={(e) => setAccountNo(e.target.value)} placeholder="50200012345678" className="mt-1 font-mono" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">IFSC Code</label>
                      <Input value={ifsc} onChange={(e) => setIfsc(e.target.value.toUpperCase())} placeholder="HDFC0001234" className="mt-1 font-mono" />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 pt-2">
                    <QrCode className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <span>UPI QR Collection</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">UPI ID / VPA</label>
                      <Input value={upiVpa} onChange={(e) => setUpiVpa(e.target.value)} placeholder="yourbusiness@okicici" className="mt-1 font-mono" />
                    </div>
                    <div>
                      <label className="text-xs text-slate-500 dark:text-slate-400">UPI Payee Name</label>
                      <Input value={upiPayeeName} onChange={(e) => setUpiPayeeName(e.target.value)} placeholder={businessName || 'Business Name'} className="mt-1" />
                    </div>
                  </div>
                </div>

                <div className="md:col-span-4 rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col items-center text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-2">Live UPI QR Preview</div>
                  {previewUri ? (
                    <>
                      <QrCodeCanvas value={previewUri} size={132} alt="UPI QR Preview" />
                      <div className="mt-2 font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate max-w-full">
                        {upiVpa.trim()}
                      </div>
                    </>
                  ) : (
                    <div className="h-[132px] w-[132px] rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-3 text-[11px] text-slate-400">
                      Enter a UPI ID to preview your QR
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <Button type="button" variant="outline" onClick={() => setStep(1)} disabled={busy}>
                  Back
                </Button>
                <Button type="submit" size="lg" disabled={busy}>
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{busy ? 'Creating Workspace...' : 'Create Account & Start'}</span>
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
};
