import { useCallback, useEffect, useState } from "react";
import {
  LayoutDashboard,
  BedDouble,
  UtensilsCrossed,
  Users,
  MessageCircle,
  PhoneCall,
  Instagram,
  UserCog,
  Settings as SettingsIcon,
  LogOut,
  Menu as MenuIcon,
  Sparkles,
} from "lucide-react";
import { get, getToken, post, setToken } from "./lib/api";
import { Avatar, Loading, Toaster } from "./components/ui";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import Hotel from "./pages/Hotel";
import Restaurant from "./pages/Restaurant";
import Customers from "./pages/Customers";
import Inbox from "./pages/Inbox";
import Calls from "./pages/Calls";
import Social from "./pages/Social";
import Staff from "./pages/Staff";
import Settings from "./pages/Settings";

const ROUTES: Record<string, { label: string; icon: any; component: any; group: string; roles?: string[] }> = {
  "/": { label: "Overview", icon: LayoutDashboard, component: Dashboard, group: "Operate" },
  "/hotel": { label: "Hotel & rooms", icon: BedDouble, component: Hotel, group: "Operate" },
  "/restaurant": { label: "Restaurant", icon: UtensilsCrossed, component: Restaurant, group: "Operate" },
  "/customers": { label: "Customers", icon: Users, component: Customers, group: "Operate" },
  "/inbox": { label: "WhatsApp inbox", icon: MessageCircle, component: Inbox, group: "AI channels" },
  "/calls": { label: "Phone agent", icon: PhoneCall, component: Calls, group: "AI channels" },
  "/social": { label: "Social studio", icon: Instagram, component: Social, group: "AI channels" },
  "/staff": { label: "Team & roles", icon: UserCog, component: Staff, group: "Manage", roles: ["admin", "manager"] },
  "/settings": { label: "Settings", icon: SettingsIcon, component: Settings, group: "Manage", roles: ["admin", "manager"] },
};

function getRoute(): string {
  const hash = (window.location.hash || "#/").slice(1);
  if (!hash || hash === "/") return "/";
  return ROUTES[hash] ? hash : "/";
}

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [checking, setChecking] = useState(true);
  const [route, setRoute] = useState(getRoute());
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setChecking(false);
      return;
    }
    get("/api/auth/me")
      .then((res) => setUser(res.user))
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    const onHash = () => {
      setRoute(getRoute());
      setSidebarOpen(false);
    };
    const onUnauthorized = () => setUser(null);
    window.addEventListener("hashchange", onHash);
    window.addEventListener("pc:unauthorized", onUnauthorized);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("pc:unauthorized", onUnauthorized);
    };
  }, []);

  const logout = useCallback(async () => {
    try {
      await post("/api/auth/logout");
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
    window.location.hash = "#/";
  }, []);

  if (checking) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <Loading label="Opening Palmcourt OS" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Login onLogin={(u) => setUser(u)} />
        <Toaster />
      </>
    );
  }

  const current = ROUTES[route];
  const allowedRoutes = Object.entries(ROUTES).filter(([, r]) => !r.roles || r.roles.includes(user.role));
  const groups = Array.from(new Set(allowedRoutes.map(([, r]) => r.group)));
  const Page = current.roles && !current.roles.includes(user.role) ? Dashboard : current.component;

  return (
    <div className="app-shell">
      {sidebarOpen && <div className="sidebar-scrim" onClick={() => setSidebarOpen(false)} />}
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">P</div>
          <div>
            <div className="brand-name">Palmcourt</div>
            <div className="brand-sub">HOTEL · KITCHEN · AI</div>
          </div>
        </div>

        <nav style={{ flex: 1, overflowY: "auto" }}>
          {groups.map((group) => (
            <div key={group}>
              <div className="nav-group-label">{group.toUpperCase()}</div>
              {allowedRoutes
                .filter(([, r]) => r.group === group)
                .map(([path, r]) => {
                  const Icon = r.icon;
                  return (
                    <a
                      key={path}
                      href={`#${path}`}
                      className={`nav-item ${route === path ? "active" : ""}`}
                      onClick={() => setSidebarOpen(false)}
                    >
                      <Icon size={17} strokeWidth={2} />
                      {r.label}
                    </a>
                  );
                })}
            </div>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-status">
            <span className="pulse-dot" />
            AI agents online · WhatsApp & voice
          </div>
        </div>
      </aside>

      <div className="main-col">
        <header className="topbar">
          <button className="btn btn-ghost btn-icon hamburger" onClick={() => setSidebarOpen(true)} aria-label="Open menu">
            <MenuIcon size={19} />
          </button>
          <div className="topbar-title">{current.label}</div>
          <div className="topbar-right">
            <span className="pill pill-green" style={{ display: "inline-flex" }}>
              <Sparkles size={12} /> Agents live
            </span>
            <div className="user-chip">
              <Avatar name={user.name} />
              <div className="user-meta">
                <div className="user-name">{user.name}</div>
                <div className="user-role">{user.role}</div>
              </div>
            </div>
            <button className="btn btn-ghost btn-icon" onClick={logout} title="Sign out" aria-label="Sign out">
              <LogOut size={17} />
            </button>
          </div>
        </header>

        <main className="page">
          <Page />
        </main>
      </div>
      <Toaster />
    </div>
  );
}
