"use client";

import DatePicker from "react-multi-date-picker";
import TimePicker from "react-multi-date-picker/plugins/time_picker";
import persian from "react-date-object/calendars/persian";
import persian_fa from "react-date-object/locales/persian_fa";
import { Label } from "@/components/ui/label";
import CalendarInput from "@/components/calendar/CalendarInput";

/** Jalali date and time, e.g. "۱۴۰۵/۱۰/۱۵ ۰۸:۰۰". The admin's browser is on
 *  Tehran time, so the picked moment is Tehran time. */
export default function DateTimeField({
  id,
  label,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  value: Date | null;
  onChange: (value: Date | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <DatePicker
        calendar={persian}
        locale={persian_fa}
        calendarPosition="bottom-right"
        value={value}
        onChange={(date) => onChange(date ? date.toDate() : null)}
        format="YYYY/MM/DD HH:mm"
        plugins={[<TimePicker key="time" position="bottom" hideSeconds />]}
        render={<CalendarInput id={id} disabled={disabled} />}
        disabled={disabled}
      />
    </div>
  );
}
