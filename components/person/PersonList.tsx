"use client";

import { toPersianDigits } from "@/utils/formatNumber";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { SafePerson } from "@/schema/personSchema";
import RowActionsMenu from "@/components/table/RowActionsMenu";
import { useConfirm } from "@/components/ConfirmDialog";
import { toast } from "sonner";
import {
  useDeactivatePerson,
  useDeletePerson,
} from "@/tanstack/mutation/personMutation";
import { labels } from "@/utils/label";

interface PersonListProps {
  persons: SafePerson[];
}

export function PersonList({ persons }: PersonListProps) {
  const { confirm, dialog } = useConfirm();
  const deletePerson = useDeletePerson();
  const deactivatePerson = useDeactivatePerson();

  // Only someone without records can be deleted. The server decides; for
  // anyone else, offer to deactivate them instead.
  const handleDelete = async (person: SafePerson) => {
    const ok = await confirm({
      title: labels.confirmDeletePersonTitle,
      description: `${person.firstName} ${person.lastName} (${labels.nationalId}: ${toPersianDigits(person.IdNumber)}). ${labels.cannotBeUndone}`,
      confirmLabel: labels.delete,
      destructive: true,
    });
    if (!ok) return;

    // A failed call is toasted by the mutation hook.
    const result = await deletePerson.mutateAsync(person.id).catch(() => null);
    if (result?.data?.deleted !== false) return;

    const reason = result.data.message;
    if (!person.isActive) {
      toast.error(`${reason} ${labels.alreadyInactive}`);
      return;
    }
    const deactivate = await confirm({
      title: labels.offerDeactivateTitle,
      description: `${person.firstName} ${person.lastName}: ${reason} ${labels.deactivateEffect}`,
      confirmLabel: labels.deactivate,
    });
    if (deactivate) deactivatePerson.mutate(person.id);
  };

  return (
    <>
      {dialog}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="hidden sm:table-cell text-center">{labels.nationalId}</TableHead>
            <TableHead className="text-center">{labels.name}</TableHead>
            <TableHead className="text-center">{labels.lastName}</TableHead>
            <TableHead className="text-center">{labels.mobile}</TableHead>
            <TableHead className="hidden md:table-cell text-center">{labels.secondMobile}</TableHead>
            <TableHead className="hidden md:table-cell text-center">{labels.status}</TableHead>
            <TableHead className="text-center">{labels.rowActions}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {persons.map((person) => (
            <TableRow key={person.id}>
              <TableCell className="hidden sm:table-cell text-center">{toPersianDigits(person.IdNumber)}</TableCell>
              <TableCell className="text-center">{person.firstName}</TableCell>
              <TableCell className="text-center">{person.lastName}</TableCell>
              <TableCell className="text-center">{toPersianDigits(person.phoneOne)}</TableCell>
              <TableCell className="hidden md:table-cell text-center">
                {person.phoneTwo ? toPersianDigits(person.phoneTwo) : labels.notAvailable}
              </TableCell>
              <TableCell className="hidden md:table-cell text-center">
                {person.isActive ? labels.active : labels.inactive}
              </TableCell>
              <TableCell className="text-center">
                <RowActionsMenu
                  rowLabel={`${person.firstName} ${person.lastName}`}
                  actions={[
                    { label: labels.histories, href: `/admin/history-by-person/${person.id}` },
                    { label: labels.charges, href: `/admin/find-charge-by-person/${person.id}` },
                    { label: labels.balance, href: `/admin/person-balance/${person.id}` },
                  ]}
                  edit={{ label: labels.editInfo, href: `/admin/update-person/${person.IdNumber}` }}
                  remove={{
                    label: labels.delete,
                    onSelect: () => handleDelete(person),
                    disabled: deletePerson.isPending || deactivatePerson.isPending,
                  }}
                />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
