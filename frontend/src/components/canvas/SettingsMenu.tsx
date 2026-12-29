import { Popover } from '@base-ui/react/popover'
import { Settings } from 'lucide-react'
import { Button } from '@/src/components/ui/button'
import { TOOLBAR_POSITIONS, type ToolbarPosition } from '../../canvas/toolbarPosition'

type Props = {
  toolbarPosition: ToolbarPosition
  onToolbarPositionChange: (position: ToolbarPosition) => void
}

export function SettingsMenu({ toolbarPosition, onToolbarPositionChange }: Props) {
  return (
    <Popover.Root>
      <Popover.Trigger render={<Button variant="ghost" size="icon" aria-label="Settings" title="Settings" />}>
        <Settings />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={8} className="z-20">
          <Popover.Popup className="w-56 rounded-xl border bg-popover p-4 text-sm shadow-md outline-none popup">
            <Popover.Title className="font-medium">Settings</Popover.Title>
            <fieldset className="mt-3">
              <legend className="mb-1.5 text-muted-foreground">Toolbar position</legend>
              {TOOLBAR_POSITIONS.map((position) => (
                <label key={position} className="flex items-center gap-2 py-1 text-heading capitalize">
                  <input
                    type="radio"
                    name="toolbar-position"
                    value={position}
                    checked={position === toolbarPosition}
                    onChange={() => onToolbarPositionChange(position)}
                    className="accent-brand"
                  />
                  {position}
                </label>
              ))}
            </fieldset>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
