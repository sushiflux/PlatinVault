import { FitText } from './FitText'

/**
 * "Label · Game name" for the title of a dialog. The label stays whole on its line; the game name is a FitText, so it is never cut or split:
 * it takes the room beside the label and drops under it as a whole when there is none (see `.pv-gtl` in fit-text.css).
 */
export function GameTitleLine({ label, game }: { label: string; game: string }) {
  return (
    <span className="pv-gtl min-w-0 flex-1">
      <span className="pv-gtl-label">{label} ·</span>
      <FitText text={game} className="pv-gtl-name" />
    </span>
  )
}
