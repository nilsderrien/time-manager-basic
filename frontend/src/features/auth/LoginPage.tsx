import { isAxiosError } from 'axios';
import { type FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { type Role, setSession } from './session';

export default function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { data } = await api.post<{
        access_token: string;
        user: { role: Role };
      }>('/auth/login', { email, password });
      setSession(data.access_token, data.user.role);
      navigate(data.user.role === 'employee' ? '/' : '/dashboard');
    } catch (err) {
      setError(
        isAxiosError(err) && err.response?.status === 401
          ? 'Email ou mot de passe incorrect'
          : 'Erreur de connexion, réessayez',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <main>
      <h1>Connexion</h1>
      <form onSubmit={onSubmit}>
        <label>
          Email
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label>
          Mot de passe
          <input
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={loading}>
          {loading ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </main>
  );
}
