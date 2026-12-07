import { create } from 'zustand';
import type {
  ExternalAppStatusChangedEvent,
  Preset,
  PresetSummary,
  TrackedProcessDto,
} from '@/contracts/generated';

export interface PresetStoreState {
  presets: PresetSummary[];
  activePresetId: string | null;
  trackedProcesses: TrackedProcessDto[];
  editingPreset: Preset | null;
  pendingUntrustedPreset: Preset | null;

  setPresets: (presets: PresetSummary[]) => void;
  setActivePresetId: (id: string | null) => void;
  setTrackedProcesses: (processes: TrackedProcessDto[]) => void;
  applyProcessStatusEvent: (event: ExternalAppStatusChangedEvent) => void;
  setEditingPreset: (preset: Preset | null) => void;
  setPendingUntrustedPreset: (preset: Preset | null) => void;
}

export const usePresetStore = create<PresetStoreState>((set) => ({
  presets: [],
  activePresetId: null,
  trackedProcesses: [],
  editingPreset: null,
  pendingUntrustedPreset: null,

  setPresets: (presets) => set({ presets }),
  setActivePresetId: (activePresetId) => set({ activePresetId }),
  setTrackedProcesses: (trackedProcesses) => set({ trackedProcesses }),
  applyProcessStatusEvent: (event) =>
    set((state) => ({
      trackedProcesses: state.trackedProcesses.map((proc) =>
        proc.pid === event.pid ? { ...proc, running: event.running } : proc,
      ),
    })),
  setEditingPreset: (editingPreset) => set({ editingPreset }),
  setPendingUntrustedPreset: (pendingUntrustedPreset) => set({ pendingUntrustedPreset }),
}));
