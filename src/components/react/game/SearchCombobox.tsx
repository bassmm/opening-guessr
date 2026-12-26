import { useDeferredValue, useMemo, useRef } from "react";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
  createAutocompleteController,
} from "@ui-sdk/react/autocomplete";
import { Field, FieldError } from "@ui-sdk/react/field";
import type { Opening } from "../../../types/opening";
import { matchTitles } from "../../../scripts/pool-utils.js";

interface SearchResult {
  name: string;
  english: string | null;
}

interface SearchComboboxProps {
  pool: Opening[];
  guess: string;
  invalidGuess: boolean | string;
  disableEmptySubmit?: boolean;
  onGuessChange: (value: string) => void;
  onSubmit: (value: string) => void;
}

export default function SearchCombobox({
  pool,
  guess,
  invalidGuess,
  disableEmptySubmit = false,
  onGuessChange,
  onSubmit,
}: SearchComboboxProps) {
  const isInvalid = Boolean(invalidGuess);
  const errorMessage =
    typeof invalidGuess === "string"
      ? invalidGuess
      : "Type or select a valid anime name from the suggestions";
  const deferredGuess = useDeferredValue(guess);
  const controller = useMemo(() => createAutocompleteController(), []);
  const pendingSubmitRef = useRef<string | null>(null);

  const searchResults = useMemo<SearchResult[]>(() => {
    if (!deferredGuess.trim()) return [];
    const seen = new Set<string>();
    return (matchTitles(pool, deferredGuess) as Opening[])
      .map((a) => ({
        name: a.titles?.[0] || a.name,
        english: a.name_english || null,
      }))
      .filter((item) => {
        if (seen.has(item.name)) return false;
        seen.add(item.name);
        return true;
      })
      .slice(0, 5);
  }, [deferredGuess, pool]);

  return (
    <Field invalid={isInvalid ? true : undefined} className="w-full">
      <div className="flex gap-2">
        <Autocomplete
          value={guess}
          controller={controller}
          filter={false}
          autoHighlight={false}
          submitOnSelect={true}
          presentation="popover"
          onValueChange={(nextValue, details) => {
            onGuessChange(nextValue);
            pendingSubmitRef.current =
              details.reason === "item-press" ? nextValue : null;
            if (!nextValue.trim()) {
              controller.close();
            }
          }}
          onSubmit={(submittedValue, details) => {
            details.event?.preventDefault();
            const valueToSubmit = pendingSubmitRef.current ?? submittedValue;
            pendingSubmitRef.current = null;
            controller.close();
            if (disableEmptySubmit && !valueToSubmit.trim()) return;
            onSubmit(valueToSubmit);
          }}
        >
          <div className="flex-3 min-w-0">
            <AutocompleteInput
              aria-label="Anime name guess"
              placeholder="Type anime name..."
              className={`input input-bordered w-full ${isInvalid ? "input-error" : ""}`}
            />
          </div>
          <AutocompleteContent
            side="bottom"
            align="start"
            sideOffset={4}
            className={
              searchResults.length === 0
                ? "hidden"
                : "bg-base-100 rounded-box z-50 w-[var(--anchor-width)] shadow-lg border border-base-300 max-h-60 overflow-auto p-1 outline-none"
            }
          >
            <AutocompleteList className="flex flex-col">
              {searchResults.map((result) => (
                <AutocompleteItem
                  key={result.name}
                  value={result.name}
                  label={result.name}
                  className={({ highlighted }) =>
                    `cursor-pointer px-4 py-2 rounded-field text-left transition-colors ${
                      highlighted ? "bg-base-200" : "hover:bg-base-200"
                    }`
                  }
                >
                  <span>{result.name}</span>
                  {result.english && (
                    <span className="ml-2 opacity-60">{result.english}</span>
                  )}
                </AutocompleteItem>
              ))}
            </AutocompleteList>
          </AutocompleteContent>
        </Autocomplete>

        <button
          type="button"
          className="btn btn-primary px-6"
          onClick={() => onSubmit(guess)}
          disabled={isInvalid || (disableEmptySubmit && !guess.trim())}
        >
          Guess
        </button>
      </div>
      {isInvalid && (
        <FieldError match className="text-sm text-error mt-1">
          {errorMessage}
        </FieldError>
      )}
    </Field>
  );
}
