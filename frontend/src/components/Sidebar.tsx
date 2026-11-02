import { useState } from 'react';
import type { AuthUser, SlackStatus } from '../types/api';
import { Icon } from './Icon';

export type DashboardSection = 'scheduled' | 'sent';

interface SidebarProps {
  user: AuthUser;
  activeSection: DashboardSection;
  scheduledCount: number;
  sentCount: number;
  slack: SlackStatus | null;
  authMode: 'google' | 'development';
  onSectionChange: (section: DashboardSection) => void;
  onCompose: () => void;
  onLogout: () => void;
  onDisconnectSlack: () => void;
}

export function Sidebar(props: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <aside className="sidebar">
      <a className="sidebar-brand" href="/" aria-label="ReachInbox home"><span className="brand-glyph">ONB</span></a>
      <button className={`profile-switcher ${menuOpen ? 'is-open' : ''}`} onClick={() => setMenuOpen((open) => !open)} aria-expanded={menuOpen}>
        {props.user.avatarUrl
          ? <img className="profile-avatar" src={props.user.avatarUrl} alt="" />
          : <span className="profile-avatar fallback-avatar">{props.user.name.slice(0, 1).toUpperCase()}</span>}
        <span className="profile-summary"><strong>{props.user.name}</strong><small>{props.user.email}</small></span>
        <Icon name="chevron" size={15} className="profile-chevron" />
      </button>
      {menuOpen && <div className="profile-menu">
        <div className="profile-menu-heading">Integrations</div>
        <div className="slack-menu-line"><span className="slack-menu-icon"><Icon name="slack" size={16}/></span><span><strong>Slack</strong><small>{props.slack?.connected ? `${props.slack.teamName}${props.slack.channelName ? ` · #${props.slack.channelName}` : ''}` : 'Not connected'}</small></span></div>
        {props.slack?.connected
          ? <button className="menu-action" onClick={() => { setMenuOpen(false); props.onDisconnectSlack(); }}>Disconnect Slack</button>
          : <a className="menu-action" href="/api/integrations/slack/connect">Connect Slack</a>}
        {props.authMode === 'development' && <a className="menu-action" href="/api/auth/google">Sign in with Google</a>}
        <button className="menu-action logout-action" onClick={() => { setMenuOpen(false); props.onLogout(); }}><Icon name="logout" size={15}/> Log out</button>
      </div>}
      <button className="compose-button" onClick={props.onCompose}><Icon name="plus" size={16}/>Compose</button>
      <div className="nav-caption">CORE</div>
      <nav className="sidebar-nav" aria-label="Email folders">
        <button className={`nav-item ${props.activeSection === 'scheduled' ? 'active' : ''}`} onClick={() => props.onSectionChange('scheduled')}>
          <Icon name="clock" size={16}/><span>Scheduled</span><span className="nav-count">{props.scheduledCount}</span>
        </button>
        <button className={`nav-item ${props.activeSection === 'sent' ? 'active' : ''}`} onClick={() => props.onSectionChange('sent')}>
          <Icon name="sent" size={16}/><span>Sent</span><span className="nav-count">{props.sentCount}</span>
        </button>
      </nav>
      <div className="sidebar-footer"><span className="online-dot"/>Mail operations ready</div>
    </aside>
  );
}
