import { Icon } from './Icon';

export function LoginView({ error }: { error: string }) {
  return (
    <main className="login-stage">
      <section className="login-card">
        <h1>Login</h1>
        {error && <div className="login-error" role="alert"><Icon name="alert" size={16}/>{error}</div>}
        <a className="google-login" href="/api/auth/google"><span className="google-mark">G</span> Login with Google</a>
        <div className="login-divider"><span>or sign up through email</span></div>
        <p className="email-auth-note">Email and password sign-in isn’t enabled for this workspace yet.</p>
      </section>
    </main>
  );
}
