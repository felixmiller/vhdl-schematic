-- Testbench: add a (sel = 1) and b (sel = 0) into the accumulator
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity accu_tb is
end entity;

architecture sim of accu_tb is
  signal clk, rst, en, sel   : std_logic := '0';
  signal a, b, sum           : unsigned(3 downto 0);
  signal big, par, flag      : std_logic;
begin
  dut : entity work.accu
    port map (clk => clk, rst => rst, en => en, sel => sel, a => a, b => b,
              sum => sum, big => big, par => par, flag => flag);

  clk <= not clk after 5 ns;

  process
  begin
    a <= to_unsigned(3, 4);
    b <= to_unsigned(1, 4);
    rst <= '1';
    wait until rising_edge(clk);
    rst <= '0';
    en  <= '1';
    sel <= '1';
    for i in 1 to 3 loop          -- 3 + 3 + 3 = 9
      wait until rising_edge(clk);
    end loop;
    sel <= '0';
    wait until rising_edge(clk);  -- + 1 = 10
    en <= '0';
    wait for 1 ns;
    assert sum = 10 and big = '1' report "sum should be 10" severity error;
    wait for 20 ns;
    report "done, sum = " & integer'image(to_integer(sum));
    std.env.finish;
  end process;
end architecture;
