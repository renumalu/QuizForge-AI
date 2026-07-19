export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      attempts: {
        Row: {
          answers: Json
          breakdown: Json | null
          created_at: string
          id: string
          quiz_id: string
          score: number
          total: number
          user_id: string | null
        }
        Insert: {
          answers?: Json
          breakdown?: Json | null
          created_at?: string
          id?: string
          quiz_id: string
          score?: number
          total?: number
          user_id?: string | null
        }
        Update: {
          answers?: Json
          breakdown?: Json | null
          created_at?: string
          id?: string
          quiz_id?: string
          score?: number
          total?: number
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attempts_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      flashcard_reviews: {
        Row: {
          card_id: string
          created_at: string
          due_at: string
          ease: number
          ease_factor: number
          id: string
          interval_days: number
          last_reviewed_at: string | null
          repetitions: number
          updated_at: string
          user_id: string
        }
        Insert: {
          card_id: string
          created_at?: string
          due_at?: string
          ease?: number
          ease_factor?: number
          id?: string
          interval_days?: number
          last_reviewed_at?: string | null
          repetitions?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          card_id?: string
          created_at?: string
          due_at?: string
          ease?: number
          ease_factor?: number
          id?: string
          interval_days?: number
          last_reviewed_at?: string | null
          repetitions?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "flashcard_reviews_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "flashcards"
            referencedColumns: ["id"]
          },
        ]
      }
      flashcards: {
        Row: {
          back: string
          front: string
          id: string
          kit_id: string
          position: number
        }
        Insert: {
          back: string
          front: string
          id?: string
          kit_id: string
          position?: number
        }
        Update: {
          back?: string
          front?: string
          id?: string
          kit_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "flashcards_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "study_kits"
            referencedColumns: ["id"]
          },
        ]
      }
      kit_chunks: {
        Row: {
          created_at: string
          embedding: string | null
          end_sec: number
          id: string
          kit_id: string
          position: number
          start_sec: number
          text: string
        }
        Insert: {
          created_at?: string
          embedding?: string | null
          end_sec?: number
          id?: string
          kit_id: string
          position: number
          start_sec?: number
          text: string
        }
        Update: {
          created_at?: string
          embedding?: string | null
          end_sec?: number
          id?: string
          kit_id?: string
          position?: number
          start_sec?: number
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "kit_chunks_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "study_kits"
            referencedColumns: ["id"]
          },
        ]
      }
      plan_tasks: {
        Row: {
          completed: boolean
          day_index: number
          description: string | null
          id: string
          plan_id: string
          title: string
        }
        Insert: {
          completed?: boolean
          day_index: number
          description?: string | null
          id?: string
          plan_id: string
          title: string
        }
        Update: {
          completed?: boolean
          day_index?: number
          description?: string | null
          id?: string
          plan_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_tasks_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "study_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          user_id?: string
        }
        Relationships: []
      }
      questions: {
        Row: {
          correct: Json
          explanation: string | null
          id: string
          marks: number
          options: Json | null
          position: number
          prompt: string
          quiz_id: string
          tolerance: number | null
          type: Database["public"]["Enums"]["question_type"]
        }
        Insert: {
          correct: Json
          explanation?: string | null
          id?: string
          marks?: number
          options?: Json | null
          position?: number
          prompt: string
          quiz_id: string
          tolerance?: number | null
          type: Database["public"]["Enums"]["question_type"]
        }
        Update: {
          correct?: Json
          explanation?: string | null
          id?: string
          marks?: number
          options?: Json | null
          position?: number
          prompt?: string
          quiz_id?: string
          tolerance?: number | null
          type?: Database["public"]["Enums"]["question_type"]
        }
        Relationships: [
          {
            foreignKeyName: "questions_quiz_id_fkey"
            columns: ["quiz_id"]
            isOneToOne: false
            referencedRelation: "quizzes"
            referencedColumns: ["id"]
          },
        ]
      }
      quizzes: {
        Row: {
          created_at: string
          created_by: string | null
          description: string | null
          difficulty: string | null
          id: string
          is_public: boolean
          source_kit_id: string | null
          subject: string | null
          title: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          difficulty?: string | null
          id?: string
          is_public?: boolean
          source_kit_id?: string | null
          subject?: string | null
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          description?: string | null
          difficulty?: string | null
          id?: string
          is_public?: boolean
          source_kit_id?: string | null
          subject?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "quizzes_source_kit_id_fkey"
            columns: ["source_kit_id"]
            isOneToOne: false
            referencedRelation: "study_kits"
            referencedColumns: ["id"]
          },
        ]
      }
      study_kits: {
        Row: {
          created_at: string
          id: string
          is_public: boolean
          source_type: Database["public"]["Enums"]["kit_source"]
          source_url: string | null
          summary_md: string
          title: string
          user_id: string | null
          video_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_public?: boolean
          source_type: Database["public"]["Enums"]["kit_source"]
          source_url?: string | null
          summary_md?: string
          title: string
          user_id?: string | null
          video_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_public?: boolean
          source_type?: Database["public"]["Enums"]["kit_source"]
          source_url?: string | null
          summary_md?: string
          title?: string
          user_id?: string | null
          video_id?: string | null
        }
        Relationships: []
      }
      study_plans: {
        Row: {
          created_at: string
          exam_date: string | null
          hours_per_day: number
          id: string
          plan_json: Json
          subjects: Json
          title: string
          user_id: string
          weak_topics: Json
        }
        Insert: {
          created_at?: string
          exam_date?: string | null
          hours_per_day?: number
          id?: string
          plan_json?: Json
          subjects?: Json
          title: string
          user_id: string
          weak_topics?: Json
        }
        Update: {
          created_at?: string
          exam_date?: string | null
          hours_per_day?: number
          id?: string
          plan_json?: Json
          subjects?: Json
          title?: string
          user_id?: string
          weak_topics?: Json
        }
        Relationships: []
      }
      viva_sessions: {
        Row: {
          avg_wpm: number | null
          created_at: string
          filler_count: number | null
          final_score: number | null
          finished_at: string | null
          id: string
          kit_id: string
          overall_feedback: string | null
          status: string
          strong_topics: Json | null
          turns: Json
          user_id: string
          weak_topics: Json | null
        }
        Insert: {
          avg_wpm?: number | null
          created_at?: string
          filler_count?: number | null
          final_score?: number | null
          finished_at?: string | null
          id?: string
          kit_id: string
          overall_feedback?: string | null
          status?: string
          strong_topics?: Json | null
          turns?: Json
          user_id: string
          weak_topics?: Json | null
        }
        Update: {
          avg_wpm?: number | null
          created_at?: string
          filler_count?: number | null
          final_score?: number | null
          finished_at?: string | null
          id?: string
          kit_id?: string
          overall_feedback?: string | null
          status?: string
          strong_topics?: Json | null
          turns?: Json
          user_id?: string
          weak_topics?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "viva_sessions_kit_id_fkey"
            columns: ["kit_id"]
            isOneToOne: false
            referencedRelation: "study_kits"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      match_kit_chunks: {
        Args: {
          match_count?: number
          p_kit_id: string
          query_embedding: string
        }
        Returns: {
          chunk_position: number
          chunk_text: string
          end_sec: number
          similarity: number
          start_sec: number
        }[]
      }
    }
    Enums: {
      kit_source: "youtube" | "text"
      question_type: "mcq" | "multi" | "nat"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      kit_source: ["youtube", "text"],
      question_type: ["mcq", "multi", "nat"],
    },
  },
} as const
