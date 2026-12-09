import React from 'react';
import { assetUrl } from '../data/assets';
import { AssetLoadState } from '../hooks/useAssetPreloader';

interface LoadingOverlayProps {
  loadState: AssetLoadState;
}

export const LoadingOverlay: React.FC<LoadingOverlayProps> = ({ loadState }) => {
  return (
    <div
      className={`zn-loader ${loadState.ready ? 'is-hidden' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={loadState.ready}
    >
      <div className="zn-loader-inner">
        <div className="zn-loader-emblem-wrap">
          <div className="zn-loader-spinner" aria-hidden="true" />
          <img
            src={assetUrl('images/zoonexus.png')}
            alt="Zoonexus Crest"
            className="zn-loader-emblem"
          />
        </div>

        <h1 className="zn-loader-title">ZOONEXUS</h1>
        <p className="zn-loader-subtitle">{loadState.statusText}</p>

        <div
          className={`zn-loader-track ${loadState.isIndeterminate ? 'is-indeterminate' : ''}`}
          role="progressbar"
          aria-valuenow={loadState.isIndeterminate ? undefined : loadState.percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Loading Zoonexus website assets"
        >
          <div
            className="zn-loader-fill"
            style={loadState.isIndeterminate ? undefined : { width: `${loadState.percent}%` }}
          />
        </div>

        <div className="zn-loader-meta">
          <span>
            {loadState.videoVariant === '9x16' ? 'Mobile Stream (9:16)' : 'Desktop Stream (16:9)'}
          </span>
          <span className="zn-loader-percent">
            {loadState.isIndeterminate ? 'Streaming...' : `${loadState.percent}%`}
          </span>
        </div>
      </div>
    </div>
  );
};
