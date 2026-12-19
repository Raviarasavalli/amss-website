import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { CalendarHeart, Users, Star, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';
import { fetchAdminOverview } from '../../services/api';

function AdminDashboard() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Dashboard Overview | AMSS Admin';
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
    } catch (err) {
      setError(err?.message || 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  return (
    <AdminLayout title="Dashboard Overview">
      {error && (
        <div className="admin-alert admin-alert--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-btn admin-btn--secondary admin-btn--sm"
            onClick={loadOverview}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {loading && !overview ? (
        <div className="admin-loading">Loading dashboard overview...</div>
      ) : overview ? (
        <>
          <div className="admin-stats-grid">
            <div className="admin-stat-card">
              <div className="admin-stat-card__icon">
                <CalendarHeart size={24} aria-hidden="true" />
              </div>
              <div>
                <div className="admin-stat-card__value">
                  {overview.counts?.totalActivities ?? 0}
                </div>
                <div className="admin-stat-card__label">Total Activities</div>
              </div>
            </div>

            <div className="admin-stat-card">
              <div className="admin-stat-card__icon">
                <Users size={24} aria-hidden="true" />
              </div>
              <div>
                <div className="admin-stat-card__value">
                  {overview.counts?.totalTeamMembers ?? 0}
                </div>
                <div className="admin-stat-card__label">Total Team Members</div>
              </div>
            </div>

            <div className="admin-stat-card">
              <div className="admin-stat-card__icon">
                <Star size={24} aria-hidden="true" />
              </div>
              <div>
                <div className="admin-stat-card__value">
                  {overview.counts?.featuredActivities ?? 0}
                </div>
                <div className="admin-stat-card__label">Featured Activities</div>
              </div>
            </div>
          </div>

          <div className="admin-two-col">
            <section className="admin-panel">
              <div className="admin-panel__header">
                <h2 className="admin-panel__title">Recently Added Activities</h2>
                <Link to="/admin/activities" className="admin-btn admin-btn--secondary admin-btn--sm">
                  Manage Activities
                </Link>
              </div>
              {overview.recentActivities?.length > 0 ? (
                <ul className="admin-recent-list">
                  {overview.recentActivities.map((act) => (
                    <li key={act.id}>
                      <div>
                        <div className="admin-recent-title">{act.title}</div>
                        <div className="admin-recent-meta">{act.date || act.location}</div>
                      </div>
                      {act.featured && <span className="admin-badge">Featured</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="admin-empty">No activities found yet.</div>
              )}
            </section>

            <section className="admin-panel">
              <div className="admin-panel__header">
                <h2 className="admin-panel__title">Recently Added Team Members</h2>
                <Link to="/admin/team" className="admin-btn admin-btn--secondary admin-btn--sm">
                  Manage Team
                </Link>
              </div>
              {overview.recentTeamMembers?.length > 0 ? (
                <ul className="admin-recent-list">
                  {overview.recentTeamMembers.map((member) => (
                    <li key={member.id}>
                      <div>
                        <div className="admin-recent-title">{member.name}</div>
                        <div className="admin-recent-meta">{member.role || member.designation}</div>
                      </div>
                      <span className="admin-badge admin-badge--muted">
                        #{member.displayOrder ?? 0}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="admin-empty">No team members found yet.</div>
              )}
            </section>
          </div>
        </>
      ) : null}
    </AdminLayout>
  );
}

export default AdminDashboard;
