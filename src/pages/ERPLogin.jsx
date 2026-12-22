import {useLanguage} from '@/lib/LanguageContext';
import {peopleText} from '@/lib/peopleAccounts';
import HelpLink from '@/components/help/HelpLink';
import BrandLogo from '@/components/BrandLogo';
import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/api/supabaseClient';
import { ROLES, ROLE_HOME } from '@/lib/RoleContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Building2, UserCheck, User, Package, Truck,
  Eye, EyeOff, Loader2, ArrowLeft, ShieldCheck, LogIn, Wallet
} from 'lucide-react';
import { toast } from 'sonner';
import { withStartupDeadline } from '@/lib/startupReadDeadline';
import { safeInternalReturnTo } from '@/lib/publicPlanCheckout';

const LoginInstallBanner = React.lazy(() => import('@/components/pwa/PWAInstallBanner'));

const ROLE_CONFIG = [
  {
    role: ROLES.OWNER,
    label: 'Owner',
    description: 'Full access to all branches and settings',
    icon: Building2,
    color: 'from-violet-600 to-purple-700',
    border: 'border-violet-500/40',
    bg: 'bg-violet-500/10',
    textColor: 'text-violet-300',
  },
  {
    role: ROLES.MANAGER,
    label: 'Branch Manager',
    description: 'Manage your assigned branch',
    icon: UserCheck,
    color: 'from-emerald-600 to-teal-700',
    border: 'border-emerald-500/40',
    bg: 'bg-emerald-500/10',
    textColor: 'text-emerald-300',
  },
  {
    role: ROLES.EMPLOYEE,
    label: 'Employee',
    description: 'Attendance, tasks and schedule',
    icon: User,
    color: 'from-amber-600 to-orange-700',
    border: 'border-amber-500/40',
    bg: 'bg-amber-500/10',
    textColor: 'text-amber-300',
  },
  {
    role: ROLES.DRIVER,
    label: 'Delivery Driver',
    description: 'Your sales, delivery history and daily reports',
    icon: Truck,
    color: 'from-blue-600 to-cyan-700',
    border: 'border-blue-500/40',
    bg: 'bg-blue-500/10',
    textColor: 'text-blue-300',
  },
  {
    role: ROLES.SUPPLIER,
    label: 'Supplier',
    description: 'Purchase orders and invoices',
    icon: Package,
    color: 'from-slate-600 to-slate-700',
    border: 'border-slate-500/40',
    bg: 'bg-slate-500/10',
    textColor: 'text-slate-300',
  },
];

export default function ERPLogin() {
  const navigate = useNavigate();
  const {lang}=useLanguage(); const partnerLabels=peopleText(lang);
  const [searchParams] = useSearchParams();
  const requestedPath = safeInternalReturnTo(searchParams.get('returnTo') || searchParams.get('next'), '');
  const postAuthenticationDestination = /^\/(erp-login|auth)(?:[/?#]|$)/i.test(requestedPath) ? '' : requestedPath;
  const ownerRegistrationPath = `/erp-register?owner=1${postAuthenticationDestination ? `&returnTo=${encodeURIComponent(postAuthenticationDestination)}` : ''}`;
  const [selectedRole, setSelectedRole] = useState(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState('');
  const reportLoginError = message => { setLoginError(message); toast.error(message); };
  const [step, setStep] = useState('role'); // 'role' | 'credentials'

  // Pre-select role from URL param (e.g. /erp-login?role=manager)
  useEffect(() => {
    const roleParam = searchParams.get('role');
    if (roleParam) {
      const found = ROLE_CONFIG.find(r => r.role === roleParam);
      if (found) { setSelectedRole(found); setStep('credentials'); }
    }
  }, []);

  const generation = React.useRef(0);
  const [retry, setRetry] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  // A late restore must never override a newer sign-in or route change.
  useEffect(() => {
    const request = ++generation.current;
    const current = () => request === generation.current;
    async function restore() {
      const { data, error } = await withStartupDeadline(supabase.auth.getSession());
      if (error) throw error;
      if (!current() || !data?.session) return;
      const { data: context, error: failure } = await withStartupDeadline(supabase.rpc('erp_get_session_context'));
      if (!current()) return;
      if (failure && failure.code !== '42501') throw failure;
      if (context?.id && context.id !== data.session.user?.id) throw new Error('ERP_IDENTITY_CHANGED');
      if (!failure && context?.role) {
        const home = context.home_path || ROLE_HOME[context.role] || '/owner-command-center';
        navigate(postAuthenticationDestination || home, { replace: true });
        return;
      }
      const partners = await withStartupDeadline(supabase.rpc('erp_partner_portal_accounts'));
      if (partners.error) throw partners.error;
      if (current() && partners.data?.length) navigate('/wallet-portal', {replace:true});
    }
    restore().catch(() => { if (current()) setUnavailable(true); });
    return () => { generation.current += 1; };
  }, [navigate, postAuthenticationDestination, retry]);

  const handleRoleSelect = (roleConfig) => {
    setLoginError('');
    setSelectedRole(roleConfig);
    setStep('credentials');
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    if (loading) return;
    const request = ++generation.current;
    setUnavailable(false);
    setLoginError('');
    if (!email || !password) {
      reportLoginError('Please enter your email and password');
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await withStartupDeadline(supabase.auth.signInWithPassword({ email, password }), 15000);
      if (request !== generation.current) return;
      if (error) {
        reportLoginError(error.message);
        setLoading(false);
        return;
      }

      // Resolve the complete role, store, branch, status and effective permissions
      // from one canonical database function. Profiles and user metadata are not
      // authorization sources.
      const { data: context, error: contextError } = await withStartupDeadline(supabase.rpc('erp_get_session_context'));
      if (request !== generation.current) return;
      if (contextError && contextError.code !== '42501') {
        setUnavailable(true);
        return;
      }

      if (context?.id && context.id !== data.user.id) throw new Error('ERP_IDENTITY_CHANGED');
      if (contextError || !context) {
        const {data:partners,error:walletError}=await withStartupDeadline(supabase.rpc('erp_partner_portal_accounts'));
        if (request !== generation.current) return;
        if (walletError && walletError.code !== '42501') throw walletError;
        if(partners?.length){navigate('/wallet-portal',{replace:true});return;}
        const { data: mem, error: membershipError } = await withStartupDeadline(supabase
          .from('erp_memberships')
          .select('status, role')
          .eq('user_id', data.user.id)
          .maybeSingle());
        if (request !== generation.current) return;
        if (membershipError) throw membershipError;

        if (mem?.status === 'pending') {
          reportLoginError('Your registration is pending approval. Please wait for the Owner to approve your account.');
          await withStartupDeadline(supabase.auth.signOut());
          setLoading(false);
          return;
        }
        if (mem?.status === 'rejected') {
          reportLoginError('Your account registration was rejected. Please contact the Owner.');
          await withStartupDeadline(supabase.auth.signOut());
          setLoading(false);
          return;
        }
        if (mem?.status === 'suspended') {
          reportLoginError('Your account has been suspended. Please contact the Owner.');
          await withStartupDeadline(supabase.auth.signOut());
          setLoading(false);
          return;
        }
        await withStartupDeadline(supabase.auth.signOut());
        reportLoginError('This identity is not active yet. Open the secure invitation link issued by your organization owner.');
        setLoading(false);
        return;
      }

      // Portal selection is a security boundary, including the Owner portal.
      if (!selectedRole || context.role !== selectedRole.role) {
        reportLoginError(`This account belongs to the ${context.role} portal. Please select the correct portal.`);
        await withStartupDeadline(supabase.auth.signOut());
        setLoading(false);
        return;
      }
      const home = context.home_path || ROLE_HOME[context.role] || '/owner-command-center';
      toast.success(`Welcome back, ${context.full_name || email}!`);
      navigate(postAuthenticationDestination || home, { replace: true });
    } catch (error) {
      if (request !== generation.current) return;
      if (error?.message === 'ERP_STARTUP_TIMEOUT' || navigator.onLine === false) {
        setUnavailable(true);
        return;
      }
      reportLoginError('Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const roleConfig = selectedRole;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      {/* Background pattern */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-violet-600/10 rounded-full blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-blue-600/10 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-2xl">
        <nav className="mb-4 flex flex-wrap items-center justify-between gap-3 text-slate-200">
          <Link to="/" data-testid="portal-back-to-landing" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3 py-2 text-sm font-semibold text-slate-100 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
            <ArrowLeft aria-hidden="true" className={`h-4 w-4 shrink-0 ${lang==='ar'||lang==='fa'?'rotate-180':''}`} />
            {lang==='fa'?'برگشت به صفحه اصلی':lang==='ar'?'العودة إلى الصفحة الرئيسية':'Back to Home'}
          </Link>
          <HelpLink guide="start" />
        </nav>
        {/* Header */}
        <BrandLogo className="mx-auto mb-6 h-20 w-auto max-w-full" />
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2 bg-white/5 border border-white/10 rounded-full px-4 py-1.5 mb-4">
            <ShieldCheck className="w-4 h-4 text-violet-400" />
            <span className="text-slate-300 text-sm font-medium">Secure ERP Portal</span>
          </div>
          <h1 className="text-3xl font-black text-white mb-2">
            {step === 'role' ? 'Select Your Portal' : `${roleConfig?.label} Login`}
          </h1>
          <p className="text-slate-400 text-sm">
            {step === 'role'
              ? 'Choose the portal that matches your role to continue'
              : `Sign in to your ${roleConfig?.label} account`}
          </p>
        </div>

        {unavailable && <div role="alert" className="mb-4 rounded-xl border border-amber-400/50 p-4 text-white">
          {lang === 'fa' ? 'بررسی نشست تکمیل نشد. اتصال را بررسی کنید.' : lang === 'ar' ? 'تعذر التحقق من الجلسة. تحقق من الاتصال.' : 'Session verification unavailable. Check your connection.'}
          <button type="button" className="mx-3 min-h-11 underline" onClick={() => { setUnavailable(false); setRetry(n => n + 1); }}>
            {lang === 'fa' ? 'تلاش دوباره' : lang === 'ar' ? 'إعادة المحاولة' : 'Try Again'}
          </button>
        </div>}
        {step === 'role' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button type="button" className="group flex min-h-24 min-w-0 items-start gap-3 rounded-2xl border border-blue-400/60 bg-gradient-to-r from-blue-600/25 to-indigo-700/20 p-4 text-start text-blue-100 transition-colors hover:bg-blue-500/30" onClick={()=>navigate('/wallet-portal')}>
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-blue-500/20"><Wallet className="size-6"/></span>
              <span className="min-w-0"><strong className="block text-base font-black">{lang==='fa'?'ورود به مرکز بانکداری والت':lang==='ar'?'دخول المحفظة البنكية':'Wallet Banking Login'}</strong><span className="mt-1 block text-xs leading-5 text-blue-100/80">{partnerLabels.accountHelp}</span></span>
            </button>
            <button type="button" className="flex min-h-24 items-center rounded-2xl border border-teal-400/60 bg-teal-900/30 p-4 text-start font-bold text-teal-100" onClick={()=>navigate('/customer-portal')}>
              {lang==='fa'?'پورتل مشتری · خریدها و حساب من':lang==='ar'?'بوابة العميل · مشترياتي وحسابي':'Customer portal · My purchases and account'}
            </button>
            {ROLE_CONFIG.map((rc) => {
              const Icon = rc.icon;
              return (
                <button
                  key={rc.role}
                  onClick={() => handleRoleSelect(rc)}
                  className={`group flex items-center gap-4 p-4 rounded-2xl border ${rc.border} ${rc.bg} hover:border-opacity-80 hover:scale-[1.02] transition-all duration-200 text-left`}
                >
                  <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${rc.color} flex items-center justify-center shrink-0 shadow-lg`}>
                    <Icon className="w-6 h-6 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className={`font-bold text-sm ${rc.textColor}`}>{rc.label}</p>
                    <p className="text-slate-500 text-xs mt-0.5 leading-tight">{rc.description}</p>
                  </div>
                </button>
              );
            })}
            {/* Never cover a role or a credential input with an install prompt. */}
            <React.Suspense fallback={null}><LoginInstallBanner inline /></React.Suspense>
          </div>
        ) : (
          <div className={`bg-white/5 border ${roleConfig?.border} rounded-2xl p-6`}>
            {/* Role badge */}
            <div className="flex items-center gap-3 mb-6 pb-4 border-b border-white/10">
              <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${roleConfig?.color} flex items-center justify-center`}>
                {roleConfig && React.createElement(roleConfig.icon, { className: 'w-5 h-5 text-white' })}
              </div>
              <div>
                <p className={`font-bold text-sm ${roleConfig?.textColor}`}>{roleConfig?.label} Portal</p>
                <p className="text-slate-500 text-xs">{roleConfig?.description}</p>
              </div>
            </div>

            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <Label htmlFor="email" className="text-slate-300 text-sm">Email Address</Label>
                <Input
                  id="email"
                  autoComplete="username"
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="mt-1.5 bg-white/5 border-white/10 text-white placeholder:text-slate-600 focus:border-violet-500"
                  required
                />
              </div>
              <div>
                <Label htmlFor="password" className="text-slate-300 text-sm">Password</Label>
                <div className="relative mt-1.5">
                  <Input
                    id="password"
                    autoComplete="current-password"
                    type={showPw ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="bg-white/5 border-white/10 text-white placeholder:text-slate-600 focus:border-violet-500 pr-10"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {loginError && <p role="alert" className="rounded-xl border border-red-400/30 bg-red-500/10 p-3 text-sm leading-6 text-red-200 break-words">{loginError}</p>}

              <Button
                type="submit"
                disabled={loading}
                className={`w-full bg-gradient-to-r ${roleConfig?.color} text-white font-bold h-11 rounded-xl`}
              >
                {loading ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Signing in…</>
                ) : (
                  <><LogIn className="w-4 h-4 mr-2" />Sign In</>
                )}
              </Button>
            </form>

            <div className="mt-4 text-center">
              {selectedRole?.role === ROLES.OWNER ? (
                <>
                  <p className="text-slate-500 text-sm">New business? Create the first Owner workspace for your organization.</p>
                  <button onClick={() => navigate(ownerRegistrationPath)} className="mt-2 text-xs font-medium text-violet-400 hover:text-violet-300">Create a new owner organization account</button>
                </>
              ) : (
                <p className="text-slate-500 text-sm">Staff accounts are invitation-only. Ask your organization owner for a secure activation link.</p>
              )}
            </div>
          </div>
        )}

        {step === 'credentials' && (
          <button
            disabled={loading}
            onClick={() => { setLoginError(''); setStep('role'); setSelectedRole(null); setEmail(''); setPassword(''); }}
            className="flex items-center gap-2 text-slate-500 hover:text-slate-300 text-sm mt-4 mx-auto transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to portal selection
          </button>
        )}

        <p className="text-center text-slate-600 text-xs mt-6">
          © 2026 BizCTRL · All rights reserved
        </p>
      </div>
    </div>
  );
}
