import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Polyline, PolylinePoint, PolylineExportBundle } from './types';
import { PolylineRenderer } from './polyline_renderer';

const STORAGE_KEY = 'ZOONEXUS_DEBUG_SAVED_POLYLINES';

const DEFAULT_TEMPLATES: Polyline[] = [
  {
    id: 'top_blue',
    name: 'Top Lane (Blue -> Red)',
    color: '#3b82f6',
    points: [],
    visible: true,
  },
  {
    id: 'top_red',
    name: 'Top Lane (Red -> Blue)',
    color: '#ef4444',
    points: [],
    visible: true,
  },
  {
    id: 'bot_blue',
    name: 'Bot Lane (Blue -> Red)',
    color: '#06b6d4',
    points: [],
    visible: true,
  },
  {
    id: 'bot_red',
    name: 'Bot Lane (Red -> Blue)',
    color: '#f97316',
    points: [],
    visible: true,
  },
];

interface PolylineEditorProps {
  renderer: PolylineRenderer | null;
  onRegisterClickHandler: (handler: ((point: PolylinePoint) => boolean) | null) => void;
}

export const PolylineEditorUI: React.FC<PolylineEditorProps> = ({
  renderer,
  onRegisterClickHandler,
}) => {
  const [polylines, setPolylines] = useState<Polyline[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Fallback to defaults
    }
    return DEFAULT_TEMPLATES;
  });

  const [activeId, setActiveId] = useState<string>(() => polylines[0]?.id ?? 'top_blue');
  const [isRecording, setIsRecording] = useState<boolean>(true);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [copyFeedback, setCopyFeedback] = useState<boolean>(false);
  const [showJsonModal, setShowJsonModal] = useState<boolean>(false);
  const [jsonText, setJsonText] = useState<string>('');

  const polylinesRef = useRef<Polyline[]>(polylines);
  polylinesRef.current = polylines;

  const activeIdRef = useRef<string>(activeId);
  activeIdRef.current = activeId;

  const isRecordingRef = useRef<boolean>(isRecording);
  isRecordingRef.current = isRecording;

  // Persist to localStorage and notify 3D renderer on change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(polylines));
    } catch {
      // Ignore localStorage write error
    }
    if (renderer) {
      renderer.update(polylines);
    }
  }, [polylines, renderer]);

  // Handle ground left-click from Babylon scene
  const handleGroundClick = useCallback((point: PolylinePoint): boolean => {
    if (!isRecordingRef.current || !activeIdRef.current) {
      return false;
    }

    const currentPolylines = polylinesRef.current;
    const targetPoly = currentPolylines.find((p) => p.id === activeIdRef.current);
    if (!targetPoly) return false;

    const roundedPoint: PolylinePoint = {
      x: Number(point.x.toFixed(2)),
      y: Number(point.y.toFixed(2)),
      z: Number(point.z.toFixed(2)),
    };

    setPolylines((prev) =>
      prev.map((p) => {
        if (p.id !== activeIdRef.current) return p;
        return {
          ...p,
          points: [...p.points, roundedPoint],
        };
      })
    );

    return true; // Click consumed by polyline editor
  }, []);

  // Register click handler with game engine
  useEffect(() => {
    onRegisterClickHandler(handleGroundClick);
    return () => {
      onRegisterClickHandler(null);
    };
  }, [handleGroundClick, onRegisterClickHandler]);

  // Actions
  const handleAddNewPolyline = () => {
    const id = `poly_${Date.now()}`;
    const colors = ['#a855f7', '#ec4899', '#10b981', '#eab308', '#6366f1', '#14b8a6'];
    const color = colors[polylines.length % colors.length]!;
    const newPoly: Polyline = {
      id,
      name: `Custom Path ${polylines.length + 1}`,
      color,
      points: [],
      visible: true,
    };
    setPolylines((prev) => [...prev, newPoly]);
    setActiveId(id);
  };

  const handleDeletePolyline = (id: string) => {
    setPolylines((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      if (activeId === id) {
        setActiveId(filtered[0]?.id ?? '');
      }
      return filtered;
    });
  };

  const handleUndoPoint = (id: string) => {
    setPolylines((prev) =>
      prev.map((p) => (p.id === id ? { ...p, points: p.points.slice(0, -1) } : p))
    );
  };

  const handleClearPoints = (id: string) => {
    if (!window.confirm('Clear all points for this polyline?')) return;
    setPolylines((prev) =>
      prev.map((p) => (p.id === id ? { ...p, points: [] } : p))
    );
  };

  const handleRename = (id: string, newName: string) => {
    setPolylines((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: newName } : p))
    );
  };

  const handleChangeColor = (id: string, newColor: string) => {
    setPolylines((prev) =>
      prev.map((p) => (p.id === id ? { ...p, color: newColor } : p))
    );
  };

  const handleToggleVisible = (id: string) => {
    setPolylines((prev) =>
      prev.map((p) => (p.id === id ? { ...p, visible: !p.visible } : p))
    );
  };

  const getExportData = (): PolylineExportBundle => {
    return {
      generatedAt: new Date().toISOString(),
      polylines: polylines.map((p) => ({
        name: p.name,
        color: p.color,
        points: p.points.map((pt) => ({ x: pt.x, z: pt.z, y: pt.y })),
      })),
    };
  };

  const handleCopyJson = async () => {
    const data = getExportData();
    const json = JSON.stringify(data, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 2500);
    } catch {
      setJsonText(json);
      setShowJsonModal(true);
    }
  };

  const handleOpenJsonModal = () => {
    setJsonText(JSON.stringify(getExportData(), null, 2));
    setShowJsonModal(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const list = parsed.polylines || parsed;
      if (!Array.isArray(list)) {
        alert('Invalid format: expected array of polylines.');
        return;
      }
      const imported: Polyline[] = list.map((item, idx) => ({
        id: `imported_${Date.now()}_${idx}`,
        name: item.name || `Imported ${idx + 1}`,
        color: item.color || '#3b82f6',
        visible: true,
        points: Array.isArray(item.points)
          ? item.points.map((pt: { x: number; z: number; y?: number }) => ({
              x: Number(pt.x),
              y: Number(pt.y ?? 0),
              z: Number(pt.z),
            }))
          : [],
      }));
      setPolylines(imported);
      if (imported[0]) setActiveId(imported[0].id);
      setShowJsonModal(false);
      alert(`Successfully imported ${imported.length} polylines!`);
    } catch (err) {
      alert(`JSON Parse Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleResetToDefault = () => {
    if (!window.confirm('Reset all polylines to default empty templates?')) return;
    setPolylines(DEFAULT_TEMPLATES);
    setActiveId('top_blue');
  };

  const activePoly = polylines.find((p) => p.id === activeId);

  return (
    <div
      style={{
        position: 'fixed',
        top: 60,
        right: 16,
        width: isCollapsed ? 260 : 360,
        maxHeight: 'calc(100vh - 80px)',
        backgroundColor: 'rgba(15, 23, 42, 0.94)',
        backdropFilter: 'blur(10px)',
        border: '1px solid #334155',
        borderRadius: 10,
        color: '#f8fafc',
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
        fontSize: 13,
        zIndex: 10000,
        boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 8px 10px -6px rgba(0, 0, 0, 0.5)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '10px 14px',
          background: 'linear-gradient(to right, #1e293b, #0f172a)',
          borderBottom: '1px solid #334155',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          userSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>📍</span>
          <strong>Polyline Map Editor</strong>
          <span
            style={{
              fontSize: 10,
              background: '#0284c7',
              color: '#ffffff',
              padding: '2px 6px',
              borderRadius: 4,
              fontWeight: 700,
            }}
          >
            DEBUG
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            style={{
              background: '#334155',
              border: 'none',
              color: '#94a3b8',
              borderRadius: 4,
              width: 24,
              height: 24,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
            title={isCollapsed ? 'Expand' : 'Collapse'}
          >
            {isCollapsed ? '+' : '−'}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div style={{ padding: 14, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Status bar */}
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              background: isRecording ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
              border: `1px solid ${isRecording ? 'rgba(34, 197, 94, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: isRecording ? '#22c55e' : '#ef4444',
                  boxShadow: isRecording ? '0 0 8px #22c55e' : 'none',
                }}
              />
              <span style={{ fontWeight: 600 }}>
                {isRecording ? 'Left-Click to Add Points' : 'Recording Paused'}
              </span>
            </div>
            <button
              onClick={() => setIsRecording(!isRecording)}
              style={{
                fontSize: 11,
                padding: '3px 8px',
                borderRadius: 4,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: isRecording ? '#dc2626' : '#16a34a',
                color: '#fff',
                fontWeight: 600,
              }}
            >
              {isRecording ? 'Pause' : 'Resume'}
            </button>
          </div>

          {/* Active selection banner */}
          {activePoly && (
            <div
              style={{
                fontSize: 12,
                color: '#cbd5e1',
                borderLeft: `4px solid ${activePoly.color}`,
                paddingLeft: 8,
              }}
            >
              Active Line: <strong>{activePoly.name}</strong> ({activePoly.points.length} points)
            </div>
          )}

          {/* Polyline List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>
              Polylines ({polylines.length})
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
              {polylines.map((poly) => {
                const isActive = poly.id === activeId;
                return (
                  <div
                    key={poly.id}
                    onClick={() => setActiveId(poly.id)}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      backgroundColor: isActive ? 'rgba(51, 65, 85, 0.8)' : 'rgba(30, 41, 59, 0.5)',
                      border: `1px solid ${isActive ? '#38bdf8' : '#334155'}`,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    {/* Color Swatch */}
                    <input
                      type="color"
                      value={poly.color}
                      onChange={(e) => {
                        e.stopPropagation();
                        handleChangeColor(poly.id, e.target.value);
                      }}
                      style={{
                        width: 20,
                        height: 20,
                        border: 'none',
                        borderRadius: 4,
                        padding: 0,
                        cursor: 'pointer',
                        backgroundColor: 'transparent',
                      }}
                      title="Change color"
                    />

                    {/* Name */}
                    <input
                      type="text"
                      value={poly.name}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => handleRename(poly.id, e.target.value)}
                      style={{
                        flex: 1,
                        background: 'transparent',
                        border: 'none',
                        borderBottom: '1px solid transparent',
                        color: '#f8fafc',
                        fontSize: 12,
                        fontWeight: isActive ? 600 : 400,
                        outline: 'none',
                      }}
                      onFocus={(e) => (e.target.style.borderBottom = '1px solid #38bdf8')}
                      onBlur={(e) => (e.target.style.borderBottom = '1px solid transparent')}
                    />

                    {/* Point Count Badge */}
                    <span
                      style={{
                        fontSize: 11,
                        padding: '1px 6px',
                        borderRadius: 10,
                        backgroundColor: '#1e293b',
                        color: '#94a3b8',
                      }}
                    >
                      {poly.points.length} pts
                    </span>

                    {/* Visibility */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleVisible(poly.id);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: poly.visible ? '#38bdf8' : '#64748b',
                        cursor: 'pointer',
                        padding: 2,
                        fontSize: 13,
                      }}
                      title={poly.visible ? 'Hide from map' : 'Show on map'}
                    >
                      {poly.visible ? '👁️' : '🕶️'}
                    </button>

                    {/* Delete */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePolyline(poly.id);
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#ef4444',
                        cursor: 'pointer',
                        padding: 2,
                        fontSize: 12,
                      }}
                      title="Delete polyline"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              onClick={handleAddNewPolyline}
              style={{
                width: '100%',
                padding: '6px 10px',
                borderRadius: 6,
                backgroundColor: '#334155',
                border: '1px dashed #64748b',
                color: '#cbd5e1',
                fontSize: 12,
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              + Add New Polyline
            </button>
          </div>

          {/* Active Polyline Actions */}
          {activePoly && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() => handleUndoPoint(activePoly.id)}
                disabled={activePoly.points.length === 0}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: 6,
                  backgroundColor: '#1e293b',
                  border: '1px solid #475569',
                  color: activePoly.points.length > 0 ? '#f8fafc' : '#64748b',
                  fontSize: 11,
                  cursor: activePoly.points.length > 0 ? 'pointer' : 'default',
                  fontWeight: 600,
                }}
              >
                ↶ Undo Point
              </button>
              <button
                onClick={() => handleClearPoints(activePoly.id)}
                disabled={activePoly.points.length === 0}
                style={{
                  flex: 1,
                  padding: '6px 10px',
                  borderRadius: 6,
                  backgroundColor: '#1e293b',
                  border: '1px solid #475569',
                  color: activePoly.points.length > 0 ? '#f87171' : '#64748b',
                  fontSize: 11,
                  cursor: activePoly.points.length > 0 ? 'pointer' : 'default',
                  fontWeight: 600,
                }}
              >
                🗑️ Clear All
              </button>
            </div>
          )}

          {/* Export & Clipboard Section */}
          <div
            style={{
              paddingTop: 10,
              borderTop: '1px solid #334155',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <button
              onClick={handleCopyJson}
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 6,
                backgroundColor: copyFeedback ? '#16a34a' : '#0284c7',
                border: 'none',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.2)',
                transition: 'background-color 0.2s',
              }}
            >
              <span>{copyFeedback ? '✓' : '📋'}</span>
              <span>{copyFeedback ? 'Copied to Clipboard!' : 'Copy JSON to Send in Chat'}</span>
            </button>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={handleOpenJsonModal}
                style={{
                  flex: 1,
                  padding: '5px 8px',
                  borderRadius: 4,
                  backgroundColor: '#1e293b',
                  border: '1px solid #475569',
                  color: '#94a3b8',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
              >
                View / Import JSON
              </button>
              <button
                onClick={handleResetToDefault}
                style={{
                  padding: '5px 8px',
                  borderRadius: 4,
                  backgroundColor: '#1e293b',
                  border: '1px solid #475569',
                  color: '#94a3b8',
                  fontSize: 11,
                  cursor: 'pointer',
                }}
                title="Reset to default lanes"
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* JSON Viewer / Import Modal */}
      {showJsonModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.75)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 20000,
            padding: 20,
          }}
          onClick={() => setShowJsonModal(false)}
        >
          <div
            style={{
              width: 500,
              maxWidth: '90vw',
              maxHeight: '80vh',
              backgroundColor: '#0f172a',
              border: '1px solid #334155',
              borderRadius: 10,
              padding: 16,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Polylines JSON Data</strong>
              <button
                onClick={() => setShowJsonModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  fontSize: 18,
                  cursor: 'pointer',
                }}
              >
                ✕
              </button>
            </div>

            <textarea
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              style={{
                width: '100%',
                height: 300,
                backgroundColor: '#1e293b',
                color: '#f8fafc',
                border: '1px solid #475569',
                borderRadius: 6,
                padding: 10,
                fontFamily: 'monospace',
                fontSize: 12,
                resize: 'vertical',
                outline: 'none',
              }}
            />

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                onClick={handleImportJson}
                style={{
                  padding: '6px 14px',
                  borderRadius: 6,
                  backgroundColor: '#0284c7',
                  border: 'none',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Import from Textarea
              </button>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(jsonText);
                  alert('Copied to clipboard!');
                }}
                style={{
                  padding: '6px 14px',
                  borderRadius: 6,
                  backgroundColor: '#16a34a',
                  border: 'none',
                  color: '#ffffff',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Copy All
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
