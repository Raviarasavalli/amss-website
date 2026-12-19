import React, { useEffect, useState, useCallback } from 'react';
import * as Icons from 'lucide-react';
import { fetchTeamMembers } from '../services/api';
import Container from '../components/common/Container';
import Section from '../components/common/Section';
import SectionTitle from '../components/common/SectionTitle';
import TeamCard from '../components/common/TeamCard';
import Button from '../components/common/Button';

function Team() {
  const [teamData, setTeamData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Meet Our Team | Aadarsha Mitra Seva Sangham (AMSS)';
  }, []);

  const loadTeam = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const members = await fetchTeamMembers();
      setTeamData(members);
    } catch (err) {
      setError(err?.message || 'Unable to load team members right now. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTeam();
  }, [loadTeam]);

  return (
    <div className="team-page-wrapper">
      {/* ── 1. PAGE HERO ───────────────────────────────────────────── */}
      <section className="team-hero" aria-label="Meet Our Team Hero">
        <img 
          src="/images/team_hero_banner.png" 
          alt="AMSS volunteer team serving the community" 
          className="team-hero__bg-img" 
        />
        <div className="team-hero__overlay" aria-hidden="true" />
        <div className="team-hero__particles" aria-hidden="true" />
        <Container>
          <div className="team-hero__content">
            <span className="team-hero__label">OUR TEAM</span>
            <h1 className="team-hero__heading">The Hearts Behind Every Act of Kindness</h1>
            <p className="team-hero__subtitle">
              Every initiative at AMSS is made possible by passionate volunteers who dedicate their time, effort, and compassion to serving the community.
            </p>
          </div>
        </Container>
      </section>

      {/* ── 2. SINGLE UNIFIED TEAM SECTION ─────────────────────────── */}
      <Section id="our-volunteers-section" variant="light">
        <Container>
          <SectionTitle 
            title="Meet Our Volunteers" 
            subtitle="Together, we believe that every act of kindness creates a stronger and more compassionate society."
            center={true}
          />

          {loading ? (
            <div className="flex flex-column flex-center" style={{ padding: 'var(--spacing-xxl) 0', textAlign: 'center' }}>
              <Icons.Loader2 size={36} className="spin" style={{ color: 'var(--color-primary)', marginBottom: 'var(--spacing-sm)' }} aria-hidden="true" />
              <p className="statistic-card__desc">Loading team members...</p>
            </div>
          ) : error ? (
            <div className="flex flex-column flex-center" style={{ padding: 'var(--spacing-xxl) 0', textAlign: 'center', gap: 'var(--spacing-md)' }} role="alert">
              <Icons.AlertCircle size={44} style={{ color: '#b91c1c' }} aria-hidden="true" />
              <h3>Could not load team members</h3>
              <p className="statistic-card__desc" style={{ maxWidth: '460px' }}>{error}</p>
              <Button type="button" variant="secondary" onClick={loadTeam}>
                <Icons.RefreshCw size={16} aria-hidden="true" />
                <span>Retry</span>
              </Button>
            </div>
          ) : teamData.length === 0 ? (
            <div className="flex flex-column flex-center" style={{ padding: 'var(--spacing-xxl) 0', textAlign: 'center' }}>
              <Icons.Users size={44} style={{ color: 'var(--color-secondary)', opacity: 0.5, marginBottom: 'var(--spacing-sm)' }} aria-hidden="true" />
              <h3>No team members to display</h3>
              <p className="statistic-card__desc" style={{ maxWidth: '400px' }}>
                Team member profiles will appear here once added.
              </p>
            </div>
          ) : (
            /* Unified Responsive Grid (4 Desktop / 3 Laptop / 2 Tablet / 1 Mobile) */
            <div className="reusable-team-grid">
              {teamData.map((member) => (
                <TeamCard 
                  key={member.id} 
                  {...member} 
                />
              ))}
            </div>
          )}
        </Container>
      </Section>


    </div>
  );
}

export default Team;
