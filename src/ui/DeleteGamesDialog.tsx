import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

/** "Delete all games" while signed in: everywhere, or only here (which signs out first). */
export default function DeleteGamesDialog({
  working,
  onClose,
  onDelete,
}: {
  /** a review or import is running and will be stopped */
  working: boolean;
  onClose: () => void;
  onDelete: (where: 'everywhere' | 'here') => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false}>
        <DialogTitle>Delete all games?</DialogTitle>
        <DialogDescription>
          This also deletes their reviews, annotations, stars and lessons, and the puzzles made from them. Export a
          backup first if you want to keep them.
          {working && ' The running review or import will be stopped.'}
        </DialogDescription>
        <ul className="m-0 grid list-disc gap-1.5 pl-5 text-sm">
          <li>
            <b>Everywhere</b> deletes them from this browser, from your account's cloud copy and from every other
            signed-in device.
          </li>
          <li>
            <b>Only this browser</b> signs you out here first. Your account and other devices keep them, and signing in
            here again brings them back.
          </li>
        </ul>
        <div className="mt-1 flex flex-wrap items-center justify-end gap-2.5">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={() => onDelete('here')}>
            Only this browser
          </Button>
          <Button variant="danger" onClick={() => onDelete('everywhere')}>
            Everywhere
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
