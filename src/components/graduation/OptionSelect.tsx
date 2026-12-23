import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

interface OptionSelectProps<T> {
  options: T[];
  value: T | undefined;
  onChange: (value: T | null) => void;
  placeholder: string;
  ariaLabel: string;
  class?: string;
  triggerClass?: string;
  title?: string;
}

/**
 * @param props 選択肢、現在値、変更操作と表示設定
 * @returns 年度・学類・専攻に共通の選択欄
 */
export function OptionSelect<T extends { value: string | number | null; label: string }>(
  props: OptionSelectProps<T>,
) {
  /** @param option 一覧の再取得または利用者の操作で通知された選択肢 */
  const handleChange = (option: T | null) => {
    // 一覧の再取得で参照だけが変わったときに下位の選択を解除しない。
    if (option?.value !== props.value?.value) props.onChange(option);
  };
  return (
    <Select<T>
      class={props.class}
      value={props.value}
      onChange={handleChange}
      options={props.options}
      optionValue="value"
      placeholder={props.placeholder}
      itemComponent={({ item }) => <SelectItem item={item}>{item.rawValue.label}</SelectItem>}
    >
      <SelectTrigger aria-label={props.ariaLabel} class={props.triggerClass} title={props.title}>
        <SelectValue<T>>
          {(state) => state.selectedOption()?.label || props.placeholder}
        </SelectValue>
      </SelectTrigger>
      <SelectContent />
    </Select>
  );
}
