with Ada.Finalization;
with TC_Report; use TC_Report;

package body TC_Sjlj is
   --  GNAT-LLVM on wasm32 adds a trailing static-link parameter to every
   --  convention-Ada subprogram and passes convention-Ada access-to-
   --  subprogram values as two words (code, static link).  GHDL's
   --  declarations (grt-main.ads) are therefore not callable from C on
   --  wasm.  Ghdl_Decl keeps them as they are; the other cases use the
   --  convention-C declarations GHDL would need instead.

   --  As in grt-main.ads:
   type Run_Handler is access function return Integer;
   function Run_Through_Longjump (Hand : Run_Handler) return Integer;
   pragma Import (Ada, Run_Through_Longjump, "tc_run_through_longjump");

   --  Proposed form:
   type Run_Handler_C is access function return Integer;
   pragma Convention (C, Run_Handler_C);
   function Run_Through_Longjump_C (Hand : Run_Handler_C) return Integer;
   pragma Import (C, Run_Through_Longjump_C, "tc_run_through_longjump_c");

   --  As in grt-errors.adb (already convention C):
   procedure Maybe_Return_Via_Longjump (Val : Integer);
   pragma Import (C, Maybe_Return_Via_Longjump,
                  "tc_maybe_return_via_longjump");

   type C_Callback is access procedure with Convention => C;
   procedure Call_Through_C (Cb : C_Callback)
     with Import, Convention => C, External_Name => "tc_call_through_c";

   Exc_Error      : exception;
   Jump_Value     : Integer := 0;
   Reached_After  : Natural := 0;
   Specific_Fired : Natural := 0;
   Others_Fired   : Natural := 0;
   Local_Caught   : Natural := 0;
   Finalized      : Natural := 0;

   procedure Down (Depth : Natural) is
   begin
      if Depth = 0 then
         Maybe_Return_Via_Longjump (Jump_Value);
         Reached_After := Reached_After + 1;
      else
         Down (Depth - 1);
      end if;
   end Down;

   function Jumping_Handler return Integer is
   begin
      Down (5);
      return 1000;
   end Jumping_Handler;

   procedure Ghdl_Decl is
      R : Integer;
   begin
      Jump_Value := 7;
      R := Run_Through_Longjump (Jumping_Handler'Access);
      Check (R = 7, "GHDL declarations: longjmp returns 7, got" & R'Image);
   end Ghdl_Decl;

   function Jumping_Handler_C return Integer with Convention => C;
   function Normal_Handler_C return Integer with Convention => C;

   function Jumping_Handler_C return Integer is
   begin
      Down (5);
      return 1000;
   end Jumping_Handler_C;

   function Normal_Handler_C return Integer is
   begin
      return 42;
   end Normal_Handler_C;

   procedure Basic is
      R : Integer;
   begin
      Jump_Value := 7;
      R := Run_Through_Longjump_C (Jumping_Handler_C'Access);
      Check (R = 7, "longjmp from 6 Ada frames down returns 7, got" & R'Image);

      R := Run_Through_Longjump_C (Normal_Handler_C'Access);
      Check (R = 42, "handler that returns normally gives 42, got" & R'Image);

      for I in 1 .. 10_000 loop
         Jump_Value := -1 - (I mod 3);
         R := Run_Through_Longjump_C (Jumping_Handler_C'Access);
         exit when R /= Jump_Value;
      end loop;
      Check (R = Jump_Value, "10000 round trips with negative values");
      Check (Reached_After = 0, "code after the longjmp never runs");
   end Basic;

   type Guard is new Ada.Finalization.Limited_Controlled with null record;
   overriding procedure Finalize (G : in out Guard);

   overriding procedure Finalize (G : in out Guard) is
      pragma Unreferenced (G);
   begin
      Finalized := Finalized + 1;
   end Finalize;

   procedure Down_With_Handlers (Depth : Natural) is
   begin
      case Depth is
         when 0 =>
            Maybe_Return_Via_Longjump (Jump_Value);
            Reached_After := Reached_After + 1;
         when 1 =>
            begin
               Down_With_Handlers (0);
            exception
               when Program_Error =>
                  Specific_Fired := Specific_Fired + 1;
            end;
         when 2 =>
            begin
               Down_With_Handlers (1);
            exception
               when others =>
                  Others_Fired := Others_Fired + 1;
            end;
         when 3 =>
            declare
               G : Guard;
               pragma Unreferenced (G);
            begin
               Down_With_Handlers (2);
            end;
         when 4 =>
            --  An Ada exception raised and handled before the jump.
            begin
               if Jump_Value /= 0 then
                  raise Exc_Error;
               end if;
            exception
               when Exc_Error =>
                  Local_Caught := Local_Caught + 1;
            end;
            Down_With_Handlers (3);
         when others =>
            Down_With_Handlers (Depth - 1);
      end case;
   end Down_With_Handlers;

   function Handlers_Handler return Integer with Convention => C;

   function Handlers_Handler return Integer is
   begin
      Down_With_Handlers (6);
      return 1000;
   end Handlers_Handler;

   procedure Handlers is
      R : Integer;
   begin
      Jump_Value := 9;
      R := Run_Through_Longjump_C (Handlers_Handler'Access);
      Check (R = 9, "longjmp through frames with handlers returns 9, got"
             & R'Image);
      Check (Specific_Fired = 0, "'when Program_Error' handler not run");
      Check (Others_Fired = 0,
             "'when others' handler not run (it would swallow the jump)");
      Check (Reached_After = 0, "code after the longjmp never runs");
      Check (Local_Caught = 1, "exception handled locally before the jump");
      Info ("Finalize calls skipped by the longjmp ran anyway:"
            & Finalized'Image & " (native: 0)");

      R := Run_Through_Longjump_C (Normal_Handler_C'Access);
      Check (R = 42, "a normal run afterwards still gives 42, got" & R'Image);
   end Handlers;

   function Raising_Handler return Integer with Convention => C;

   function Raising_Handler return Integer is
   begin
      if Jump_Value /= 12345 then
         raise Exc_Error with "through setjmp frame";
      end if;
      return 0;
   end Raising_Handler;

   procedure Raising_Cb with Convention => C;

   procedure Raising_Cb is
   begin
      raise Exc_Error with "through plain C frame";
   end Raising_Cb;

   procedure Exc_Through is
      R      : Integer := 0;
      Caught : Boolean := False;
   begin
      begin
         R := Run_Through_Longjump_C (Raising_Handler'Access);
      exception
         when Exc_Error =>
            Caught := True;
      end;
      Check (Caught, "Ada exception propagates out through the setjmp frame");

      Jump_Value := 11;
      R := Run_Through_Longjump_C (Jumping_Handler_C'Access);
      Check (R = 11, "longjmp still works afterwards, got" & R'Image);

      Caught := False;
      begin
         Call_Through_C (Raising_Cb'Access);
      exception
         when Exc_Error =>
            Caught := True;
      end;
      Check (Caught, "Ada exception propagates through a plain C frame");
   end Exc_Through;
end TC_Sjlj;
