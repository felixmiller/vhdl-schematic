with Ada.Exceptions;
with Ada.Finalization;
with Ada.Text_IO;

package body Mixed is

   Fin_Count : int := 0;
   Reraised  : int := 0;

   type Probe is new Ada.Finalization.Limited_Controlled with null record;
   overriding procedure Finalize (P : in out Probe);

   overriding procedure Finalize (P : in out Probe) is
      pragma Unreferenced (P);
   begin
      Fin_Count := Fin_Count + 1;
   end Finalize;

   function Add (A, B : int) return int is
   begin
      return A + B;
   end Add;

   function Call_Back (F : Int_Fn; X : int) return int is
   begin
      return F (X) + 1;
   end Call_Back;

   procedure Dive (Depth : int) is
      P : Probe;
      pragma Unreferenced (P);
   begin
      if Depth <= 1 then
         raise Constraint_Error with "deep";
      end if;
      if Depth = 3 then
         begin
            Dive (Depth - 1);
         exception
            when Constraint_Error =>
               Reraised := Reraised + 1;
               raise;
         end;
      else
         Dive (Depth - 1);
      end if;
   end Dive;

   function Raise_Handled (Depth : int) return int is
   begin
      Fin_Count := 0;
      Reraised := 0;
      Dive (Depth);
      return -1;
   exception
      when E : Constraint_Error =>
         if Ada.Exceptions.Exception_Message (E) /= "deep" then
            return -2;
         end if;
         if Reraised /= 1 then
            return -4;
         end if;
         return Fin_Count;
      when others =>
         return -3;
   end Raise_Handled;

   procedure Put_Number (N : int) is
   begin
      Ada.Text_IO.Put_Line ("ada" & int'Image (N));
   end Put_Number;

   procedure Raise_Out (N : int) is
   begin
      raise Program_Error with "out" & int'Image (N);
   end Raise_Out;

   function Handle_Around (F : Int_Fn; X : int) return int is
   begin
      return F (X);
   exception
      when Program_Error =>
         return 100;
   end Handle_Around;

   function Cleanup_Around (F : Int_Fn; X : int) return int is
      P : Probe;
      pragma Unreferenced (P);
   begin
      return F (X);
   end Cleanup_Around;

   function Guarded_Call (F : Int_Fn; X : int) return int is
   begin
      return F (X);
   exception
      when Constraint_Error =>
         return -1;
   end Guarded_Call;

   function Finalized return int is
   begin
      return Fin_Count;
   end Finalized;

end Mixed;
