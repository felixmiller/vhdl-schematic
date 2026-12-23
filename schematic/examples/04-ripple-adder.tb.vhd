-- Testbench: all 512 input combinations, checked against numeric_std
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity ripple_adder_tb is
end entity;

architecture sim of ripple_adder_tb is
  signal a, b, s   : std_logic_vector(3 downto 0);
  signal cin, cout : std_logic;
begin
  dut : entity work.ripple_adder port map (a => a, b => b, cin => cin, s => s, cout => cout);

  process
    variable sum : unsigned(4 downto 0);
    variable errors : natural := 0;
  begin
    for c in 0 to 1 loop
      for i in 0 to 15 loop
        for j in 0 to 15 loop
          a   <= std_logic_vector(to_unsigned(i, 4));
          b   <= std_logic_vector(to_unsigned(j, 4));
          cin <= '1' when c = 1 else '0';
          wait for 10 ns;
          sum := to_unsigned(i + j + c, 5);
          if cout & s /= std_logic_vector(sum) then
            errors := errors + 1;
          end if;
        end loop;
      end loop;
    end loop;
    assert errors = 0 report integer'image(errors) & " wrong sums" severity error;
    report "done, " & integer'image(errors) & " errors";
    std.env.finish;
  end process;
end architecture;
