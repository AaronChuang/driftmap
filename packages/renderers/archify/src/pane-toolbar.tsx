import {maximumScale, minimumScale, percent, zoomStep} from './constants.js'
import type {SaveState} from './pane-save.js'
import type {PaneZoom} from './pane-zoom.js'
import {t} from './words.js'

/** The pane's zoom buttons, the minimap switch and, where the host can save, the image export. */
export function ZoomControls({
  zoom,
  minimap,
  onMinimap,
  saving,
}: {
  zoom: PaneZoom
  minimap: boolean
  onMinimap: (shown: boolean) => void
  saving: {state: SaveState; save: () => void} | undefined
}) {
  return (
    <div className="ad-zoom" role="group" aria-label={t('縮放', 'Zoom')}>
      <button
        type="button"
        onClick={() => zoom.zoomBy(1 / zoomStep)}
        disabled={zoom.scale <= minimumScale}
        aria-label={t('縮小', 'Zoom out')}
      >
        −
      </button>
      <button
        type="button"
        onClick={() => zoom.setZoom(1)}
        aria-label={t('實際大小', 'Actual size')}
        title={t('拖曳移動圖；⌘/Ctrl＋滾輪或觸控板縮放；鍵盤 + − 0', 'Drag to move; ⌘/Ctrl + wheel or a pinch to zoom; keys + − 0')}
      >
        {Math.round(zoom.scale * percent)}%
      </button>
      <button type="button" onClick={() => zoom.zoomBy(zoomStep)} disabled={zoom.scale >= maximumScale} aria-label={t('放大', 'Zoom in')}>
        +
      </button>
      <button
        type="button"
        aria-pressed={zoom.zoom === 'fit'}
        onClick={() => zoom.setZoom('fit')}
        title={t('縮放到整張圖都放得下', 'Zoom out until the whole diagram fits')}
      >
        {t('符合畫面', 'Fit')}
      </button>
      <button
        type="button"
        aria-pressed={minimap}
        onClick={() => onMinimap(!minimap)}
        title={t(
          '放大後在右下角顯示整張圖的縮圖，點或拖曳可移到那裡',
          'While zoomed in, a small copy of the whole diagram in the corner; click or drag it to move there',
        )}
      >
        {t('小地圖', 'Minimap')}
      </button>
      {saving ? (
        <button
          type="button"
          onClick={saving.save}
          disabled={saving.state === 'saving'}
          title={t('把整張圖存成 PNG 圖片', 'Save the whole diagram as a PNG image')}
        >
          {saveLabel(saving.state)}
        </button>
      ) : null}
    </div>
  )
}

function saveLabel(state: SaveState): string {
  if (state === 'saving') return t('匯出中…', 'Saving…')
  if (state === 'failed') return t('匯出失敗', 'Could not save')
  return t('匯出 PNG', 'Save PNG')
}
