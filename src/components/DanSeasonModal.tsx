import React, { useState } from 'react';
import { Award, CheckCircle2, Lock, Play, Shield, Trophy, X } from 'lucide-react';
import {
  DAN_COURSES,
  SEASON_2027_REWARDS,
  getSeasonTierInfo,
  resolveCourseCharts,
  type DanCourse,
  type Season2027State,
} from '../progression/DanAndSeason';
import type { PulseChart } from '../types/chart';

interface DanSeasonModalProps {
  charts: readonly PulseChart[];
  season: Season2027State;
  onStartDanCourse: (course: DanCourse, resolvedCharts: PulseChart[]) => void;
  onEquipTitle: (title: string) => void;
  onClose: () => void;
}

export const DanSeasonModal: React.FC<DanSeasonModalProps> = ({
  charts,
  season,
  onStartDanCourse,
  onEquipTitle,
  onClose,
}) => {
  const [tab, setTab] = useState<'dan' | 'season'>('dan');
  const tierInfo = getSeasonTierInfo(season.xp);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        background: 'rgba(2,6,23,0.8)',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        className="glass-panel"
        style={{
          width: 'min(720px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          borderRadius: 18,
          padding: 20,
          border: '1px solid rgba(250,204,21,0.35)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Trophy size={22} color="#facc15" />
            <div>
              <h2 className="font-display" style={{ margin: 0, fontSize: 18 }}>
                段位道場 & 2027 免費賽季通行證
              </h2>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>
                當前稱號：<strong style={{ color: '#fef08a' }}>{season.equippedTitle}</strong> • 總經驗 {season.xp} XP（TIER {tierInfo.tier}/20）
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="關閉"
            style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 6 }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Season XP bar */}
        <div
          style={{
            padding: 12,
            borderRadius: 12,
            background: 'rgba(15,23,42,0.82)',
            border: '1px solid rgba(250,204,21,0.25)',
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
            <span style={{ color: '#fef08a', fontWeight: 800 }}>2027 SEASON PASS（全免費成就）</span>
            <span style={{ color: '#cbd5e1' }}>
              {tierInfo.maxed ? 'MAX TIER 20' : `${tierInfo.currentXp} / ${tierInfo.nextXp} XP`}
            </span>
          </div>
          <div style={{ height: 10, borderRadius: 999, background: 'rgba(2,6,23,0.9)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${Math.round(tierInfo.progress01 * 100)}%`,
                height: '100%',
                background: 'linear-gradient(90deg, #22d3ee, #c084fc, #facc15)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            onClick={() => setTab('dan')}
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: 10,
              border: `1.5px solid ${tab === 'dan' ? '#facc15' : 'rgba(148,163,184,0.25)'}`,
              background: tab === 'dan' ? 'rgba(250,204,21,0.18)' : 'rgba(15,23,42,0.6)',
              color: tab === 'dan' ? '#fef08a' : '#cbd5e1',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Shield size={15} /> 段位認證（4 曲連戰）
          </button>
          <button
            type="button"
            onClick={() => setTab('season')}
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: 10,
              border: `1.5px solid ${tab === 'season' ? '#22d3ee' : 'rgba(148,163,184,0.25)'}`,
              background: tab === 'season' ? 'rgba(34,211,238,0.16)' : 'rgba(15,23,42,0.6)',
              color: tab === 'season' ? '#67e8f9' : '#cbd5e1',
              fontWeight: 800,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Award size={15} /> 獎勵與稱號 ({season.unlockedTitles.length})
          </button>
        </div>

        {tab === 'dan' ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 12 }}>
            {DAN_COURSES.map((course) => {
              const rec = season.danRecords[course.id];
              const resolved = resolveCourseCharts(course, charts);
              return (
                <div
                  key={course.id}
                  style={{
                    padding: 14,
                    borderRadius: 14,
                    background: 'rgba(15,23,42,0.82)',
                    border: `1.5px solid ${rec?.cleared ? course.accent : 'rgba(148,163,184,0.22)'}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span
                      className="font-display"
                      style={{
                        padding: '4px 10px',
                        borderRadius: 8,
                        background: `${course.accent}28`,
                        color: course.accent,
                        fontWeight: 900,
                        fontSize: 13,
                      }}
                    >
                      {course.rankBadge}
                    </span>
                    <span style={{ fontSize: 11, color: rec?.cleared ? '#34d399' : '#94a3b8', fontWeight: 700 }}>
                      {rec?.cleared ? `已認證 ${rec.bestAvgAccuracy.toFixed(1)}%` : course.levelLabel}
                    </span>
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 15, color: '#f8fafc' }}>{course.name}</div>
                  <div style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.4 }}>{course.description}</div>
                  <div style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {resolved.map((c, idx) => (
                      <div key={c.id} style={{ opacity: 0.9 }}>
                        {idx + 1}. {c.title} <span style={{ color: '#64748b' }}>[{c.difficulty} LV.{c.level}]</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ fontSize: 11, color: '#fef08a', marginTop: 2 }}>
                    通關獎勵：稱號「{course.rewardTitle}」＋ {course.rewardXp} XP
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onStartDanCourse(course, resolved);
                      onClose();
                    }}
                    style={{
                      marginTop: 4,
                      padding: '9px 12px',
                      borderRadius: 10,
                      border: 'none',
                      background: course.accent,
                      color: '#020617',
                      fontWeight: 900,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                    }}
                  >
                    <Play size={14} /> 開始挑戰（共用血條）
                  </button>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700 }}>已解鎖稱號（點選立即裝備）：</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {season.unlockedTitles.map((t) => {
                const active = season.equippedTitle === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onEquipTitle(t)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 999,
                      border: `1.5px solid ${active ? '#facc15' : 'rgba(148,163,184,0.3)'}`,
                      background: active ? 'rgba(250,204,21,0.2)' : 'rgba(15,23,42,0.75)',
                      color: active ? '#fef08a' : '#e2e8f0',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                    }}
                  >
                    {active ? '★ ' : ''}{t}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700, marginTop: 8 }}>賽季階級獎勵：</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(195px, 1fr))', gap: 8 }}>
              {SEASON_2027_REWARDS.map((r) => {
                const unlocked = season.xp >= r.xpRequired;
                return (
                  <div
                    key={r.tier}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: unlocked ? 'rgba(34,211,238,0.12)' : 'rgba(15,23,42,0.65)',
                      border: `1px solid ${unlocked ? 'rgba(34,211,238,0.45)' : 'rgba(148,163,184,0.18)'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 10, color: unlocked ? '#67e8f9' : '#64748b', fontWeight: 800 }}>
                        TIER {r.tier} • {r.xpRequired} XP
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: unlocked ? '#f8fafc' : '#94a3b8' }}>
                        {r.label}
                      </div>
                    </div>
                    {unlocked ? <CheckCircle2 size={16} color="#34d399" /> : <Lock size={15} color="#475569" />}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
