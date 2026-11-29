export type AccountMode = 'single' | 'batch';
export type FilterType = '推直播' | '推商品';
export type ScriptStatus = 'success' | 'platform_no_data' | 'user_skipped' | 'failed' | 'pending';
export type ActionType = 'none' | 'retry' | 'skip_script' | 'manual' | 'circuit_breaker';

export interface AccountConfig {
  alias: string;
  accountId?: string;
  usernameCredentialKey?: string;
  passwordCredentialKey?: string;
  acceptTerms?: boolean;
}

export interface DateRange {
  start: string;
  end: string;
  timezone: 'Asia/Shanghai';
}

export interface RunSelection {
  mode: AccountMode;
  accountAliases: string[];
  filters: Record<string, FilterType>;
  dateRange: DateRange;
  forceRefresh: boolean;
}

export interface ScriptResult {
  materialId: string;
  /** True when a captured first frame still requires user review. */
  pendingUserReview?: boolean;
  firstFrameTimestamp?: number;
  firstFrameCaptureMode?: 'rendered_video_screenshot' | 'loaded-frame-fallback';
  firstFrameWidth?: number;
  firstFrameHeight?: number;
  script: string | null;
  scriptSource?: 'dom' | 'video_ocr' | 'video_ocr_title_aligned' | 'manual_verified';
  pureScript?: string | null;
  pureScriptSource?: 'clipboard' | 'dom_fallback' | 'video_ocr' | 'video_ocr_title_aligned' | 'manual_verified';
  contentFormula: string | null;
  contentFormulaSource?: 'clipboard' | 'dom_fallback';
  contentFormulaCopyAvailable?: boolean;
  ocrAttempted?: boolean;
  ocrFrameCount?: number;
  ocrRecognizedFrameCount?: number;
  ocrConfidence?: number;
  ocrTimestamps?: number[];
  ocrCaptureMode?: 'video_canvas' | 'rendered_video_screenshot';
  ocrFrameWidth?: number;
  ocrFrameHeight?: number;
  ocrRawText?: string;
  ocrTitleSimilarity?: number;
  videoDurationSeconds?: number;
  extractionVersion?: number;
  status: ScriptStatus;
  action: ActionType;
  failureType?: string;
  evidencePath?: string;
  contentSignature?: string;
  updatedAt?: string;
}

export type ContentAnalysisStatus = 'matched' | 'inferred' | 'pending_review' | 'not_applicable';

export interface ContentSegment {
  sequence: number;
  role: 'K' | 'P' | 'CTA';
  type: string;
  evidence: string;
}

export interface ContentAnalysis {
  productName: string;
  productSeries: string;
  productStatus: ContentAnalysisStatus;
  confidence: number;
  evidence: string;
  titleEvidence: string;
  scriptEvidence: string;
  recognitionSource: string;
  recognitionPolicy: string;
  candidates: string;
  framework: string;
  hookType: string;
  hookEvidence: string;
  productAnswer: string;
  sellingPointTypes: string;
  sellingPointEvidence: string;
  ctaType: string;
  ctaEvidence: string;
  relationship: string;
  segments: ContentSegment[];
}
